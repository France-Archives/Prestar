import { createContext, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Interest, LoginRequest, SessionUser, UpdateInterestsRequest, UserRole } from "@/types";
import * as authService from "@/services/authService";
import { UNAUTHENTICATED_EVENT } from "@/services/apiClient";
import { clearBookCatalogSnapshot } from "@/features/books/catalogSnapshot";

import { normalizeUserRole } from "@/utils/permissions";
import { describeError } from "@/utils/errors";

// Holds the signed-in user for the UI. This is a UX convenience only: the backend decides what a user may do.

export type AuthStatus = "loading" | "authenticated" | "unauthenticated" | "error";
export type InterestsStatus = "not-required" | "loading" | "loaded" | "error";

export interface AuthContextValue {
  user: SessionUser | null;
  status: AuthStatus;
  sessionError: string | null;
  interests: Interest[] | null;
  interestsStatus: InterestsStatus;
  interestsError: string | null;
  /** Account types this login holds. */
  accountTypes: UserRole[];
  /** The role the app uses for layouts, nav, guards and home path. `user.role` below is this value. */
  activeRole: UserRole | null;
  switchRole: (role: UserRole) => void;
  interestsVersion: number;
  login: (req: LoginRequest) => Promise<SessionUser>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  refreshInterests: () => Promise<void>;
  updateInterests: (request: UpdateInterestsRequest) => Promise<Interest[]>;
}

const roleKey = (id: string) => `prestar.activeRole.${id}`;

/** The stored choice if the account still holds it, else the primary role. */
export function resolveActiveRole(user: SessionUser): UserRole {
  let stored: string | null = null;
  try { stored = localStorage.getItem(roleKey(user.id)); } catch { /* storage blocked */ }
  const held = user.accountTypes ?? [user.role];
  return held.find((t) => t === stored) ?? user.role;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [rawUser, setUser] = useState<SessionUser | null>(null);
  const [chosen, setChosen] = useState<{ id: string; role: UserRole } | null>(null);
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [interests, setInterests] = useState<Interest[] | null>(null);
  const [interestsStatus, setInterestsStatus] = useState<InterestsStatus>("not-required");
  const [interestsError, setInterestsError] = useState<string | null>(null);
  // Everything downstream reads `user.role`, so it carries the active role; the primary one stays in rawUser.
  const activeRole = rawUser ? (chosen?.id === rawUser.id && (rawUser.accountTypes ?? [rawUser.role]).includes(chosen.role) ? chosen.role : resolveActiveRole(rawUser)) : null;
  const user = useMemo(() => (rawUser && activeRole ? { ...rawUser, role: activeRole } : null), [rawUser, activeRole]);
  const accountTypes = rawUser?.accountTypes ?? (rawUser ? [rawUser.role] : []);
  const switchRole = useCallback((role: UserRole) => {
    if (!rawUser || !(rawUser.accountTypes ?? [rawUser.role]).includes(role)) return;
    try { localStorage.setItem(roleKey(rawUser.id), role); } catch { /* storage blocked */ }
    setChosen({ id: rawUser.id, role });
  }, [rawUser]);
  const [interestsVersion, setInterestsVersion] = useState(0);
  // Newest request wins, so a slow refresh can never overwrite a newer login or logout.
  const seq = useRef(0);
  const interestsSeq = useRef(0);

  const apply = useCallback((next: SessionUser | null) => {
    const normalized = next && normalizeUserRole(next.role) ? { ...next, role: normalizeUserRole(next.role)! } : null;
    // Keep the same object when nothing changed, so consumers do not re-render on every mock commit.
    setUser((prev) => (JSON.stringify(prev) === JSON.stringify(normalized) ? prev : normalized));
    setStatus(normalized ? "authenticated" : "unauthenticated");
    setSessionError(null);
  }, []);

  const refresh = useCallback(async () => {
    const id = ++seq.current;
    setSessionError(null);
    try {
      const current = await authService.getCurrentUser();
      if (id === seq.current) apply(current);
    } catch (error) {
      if (id === seq.current) {
        setSessionError(describeError(error));
        setStatus((current) => current === "loading" ? "error" : current);
      }
    }
  }, [apply]);

  const refreshInterests = useCallback(async () => {
    const id = ++interestsSeq.current;
    if (user?.role !== "STUDENT") {
      setInterests(null);
      setInterestsError(null);
      setInterestsStatus("not-required");
      return;
    }
    setInterestsError(null);
    setInterestsStatus("loading");
    try {
      const current = await authService.getMyInterests();
      if (id === interestsSeq.current) {
        setInterests(current);
        setInterestsStatus("loaded");
      }
    } catch (error) {
      if (id === interestsSeq.current) {
        setInterestsError(describeError(error));
        setInterestsStatus("error");
      }
    }
  }, [user?.id, user?.role]);

  const updateInterests = useCallback(async (request: UpdateInterestsRequest) => {
    const updated = await authService.updateMyInterests(request);
    interestsSeq.current++;
    setInterests(updated);
    setInterestsError(null);
    setInterestsStatus("loaded");
    setInterestsVersion((v) => v + 1);
    return updated;
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (user?.role === "STUDENT") {
      void refreshInterests();
      return;
    }
    interestsSeq.current++;
    setInterests(null);
    setInterestsError(null);
    setInterestsStatus("not-required");
  }, [user?.id, user?.role, refreshInterests]);



  // The API client raises this on a 401 UNAUTHENTICATED response (real backend).
  useEffect(() => {
    const onUnauthenticated = () => {
      seq.current++;
      clearBookCatalogSnapshot();
      apply(null);
    };
    window.addEventListener(UNAUTHENTICATED_EVENT, onUnauthenticated);
    return () => window.removeEventListener(UNAUTHENTICATED_EVENT, onUnauthenticated);
  }, [apply]);

  const login = useCallback(
    async (req: LoginRequest) => {
      const signedIn = await authService.login(req);
      seq.current++;
      apply(signedIn);
      return signedIn;
    },
    [apply],
  );

  const logout = useCallback(async () => {
    try {
      await authService.logout();
    } finally {
      seq.current++;
      clearBookCatalogSnapshot();
      apply(null);
    }
  }, [apply]);

  const value = useMemo<AuthContextValue>(() => ({
    user,
    accountTypes,
    activeRole,
    switchRole,
    status,
    sessionError,
    interests,
    interestsStatus,
    interestsError,
    interestsVersion,
    login,
    logout,
    refresh,
    refreshInterests,
    updateInterests,
  }), [user, accountTypes, activeRole, switchRole, status, sessionError, interests, interestsStatus, interestsError, interestsVersion, login, logout, refresh, refreshInterests, updateInterests]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}