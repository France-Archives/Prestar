import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  ArrowLeftRight,
  BadgeCheck,
  ChevronRight,
  KeyRound,
  LogOut,
  Pencil,
  Settings,
  Settings2,
  Sparkles,
  User,
} from "lucide-react";
import { ROUTES, homePathFor, settingsPathFor } from "@/app/routeConfig";
import Button from "@/components/common/Button";
import StatusBadge from "@/components/data-display/StatusBadge";
import ConfirmDialog from "@/components/feedback/ConfirmDialog";
import ChangePasswordModal from "@/components/profile/ChangePasswordModal";
import EditProfileModal from "@/components/profile/EditProfileModal";
import ProfileAvatar from "@/components/profile/ProfileAvatar";
import ProfilePhotoModal from "@/components/profile/ProfilePhotoModal";
import InterestsPicker from "@/features/student/components/InterestsPicker";
import type { UserRole } from "@/types";
import { useAuth } from "@/hooks/useAuth";
import "@/styles/profile.css";

/** Top-right circular avatar trigger. Opens a shared compact cream card popover for Student, Librarian, and Admin. */
export default function UserMenu() {
  const { user, logout, interests, interestsStatus, accountTypes, switchRole } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();

  const [open, setOpen] = useState(false);
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [editInterestsOpen, setEditInterestsOpen] = useState(false);
  const [photoModalOpen, setPhotoModalOpen] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [signOutConfirmOpen, setSignOutConfirmOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const signingOutRef = useRef(false);
  const anchorRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  // Close popover on any route change.
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  // Outside click (ignoring clicks inside modals) & Escape to close and return focus to trigger.
  useEffect(() => {
    if (!open) return;

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target;
      if (!(target instanceof Node)) return;
      if (anchorRef.current?.contains(target)) return;
      if (target instanceof Element && target.closest(".dialog-overlay")) return;
      setOpen(false);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (document.querySelector(".dialog-overlay")) return;
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  if (!user) return null;

  const isStudent = user.role === "STUDENT";
  const otherViews = accountTypes.filter((t) => t !== user.role);
  const switchTo = (role: UserRole) => {
    setOpen(false);
    switchRole(role);
    navigate(homePathFor({ role }));
  };
  const settingsTo = settingsPathFor(user);
  const settingsLabel = isStudent ? "Settings" : "Account settings";
  const SettingsIcon = isStudent ? Settings : Settings2;

  const openModalFromPopover = (setter: (v: boolean) => void) => {
    setOpen(false);
    setter(true);
  };

  const handlePopoverKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Home" && e.key !== "End") {
      return;
    }
    const rows = [
      ...(popoverRef.current?.querySelectorAll<HTMLElement>("[data-popover-row]:not([disabled])") ?? []),
    ];
    if (rows.length === 0) return;

    const currentIndex = rows.indexOf(document.activeElement as HTMLElement);
    e.preventDefault();
    if (e.key === "Home") {
      rows[0].focus();
    } else if (e.key === "End") {
      rows[rows.length - 1].focus();
    } else if (e.key === "ArrowDown") {
      rows[currentIndex < 0 ? 0 : (currentIndex + 1) % rows.length].focus();
    } else if (e.key === "ArrowUp") {
      rows[currentIndex <= 0 ? rows.length - 1 : currentIndex - 1].focus();
    }
  };

  const performSignOut = async () => {
    if (signingOutRef.current) return;
    signingOutRef.current = true;
    setSigningOut(true);
    try {
      await logout();
      navigate(ROUTES.login, { replace: true });
    } finally {
      signingOutRef.current = false;
      setSigningOut(false);
    }
  };

  return (
    <>
      <div ref={anchorRef} className="profile-menu-anchor">
        <button
          ref={triggerRef}
          type="button"
          className="profile-menu-trigger"
          aria-label="Open profile"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls="profile-popover"
          onClick={() => setOpen((v) => !v)}
        >
          <ProfileAvatar name={user.displayName} photoUrl={user.avatarUrl} size="sm" />
        </button>

        {open && (
          <div
            ref={popoverRef}
            id="profile-popover"
            role="dialog"
            aria-label="Account menu"
            className="profile-popover"
            onKeyDown={handlePopoverKeyDown}
          >
            <div className="profile-popover__arrow" aria-hidden="true" />

            <div className="profile-popover__scroll">
              <div className="profile-popover__hero">
                <Link
                  to={settingsTo}
                  className="profile-popover__gear"
                  aria-label="Settings"
                  title={settingsLabel}
                  onClick={() => setOpen(false)}
                >
                  <Settings size={18} strokeWidth={1.9} aria-hidden="true" />
                </Link>

                <ProfileAvatar
                  name={user.displayName}
                  photoUrl={user.avatarUrl}
                  size="lg"
                  onChangePhoto={() => openModalFromPopover(setPhotoModalOpen)}
                />

                <div className="profile-popover__identity">
                  <p className="profile-popover__name">{user.displayName}</p>
                  <p className="profile-popover__email">{user.email}</p>
                  <div className="profile-pills profile-popover__pills">
                    <StatusBadge status={user.role} />
                    <StatusBadge status={user.accountStatus} />
                  </div>
                </div>

                <Button
                  type="button"
                  variant="primary"
                  className="profile-popover__edit-btn"
                  onClick={() => openModalFromPopover(setEditProfileOpen)}
                >
                  <Pencil size={15} aria-hidden="true" />
                  Edit profile
                </Button>
              </div>

              <hr className="profile-popover__divider" />

              <div className="profile-popover__list" role="menu" aria-label="Account actions">
                {isStudent && (
                  <button
                    type="button"
                    role="menuitem"
                    data-popover-row=""
                    className="profile-popover__row"
                    disabled={interestsStatus === "loading"}
                    onClick={() => openModalFromPopover(setEditInterestsOpen)}
                  >
                    <Sparkles className="profile-popover__row-icon" size={18} strokeWidth={1.9} aria-hidden="true" />
                    <span className="profile-popover__row-label">Edit interests</span>
                    <ChevronRight className="profile-popover__row-chevron" size={17} aria-hidden="true" />
                  </button>
                )}

                <Link
                  to={settingsTo}
                  role="menuitem"
                  data-popover-row=""
                  className="profile-popover__row"
                  onClick={() => setOpen(false)}
                >
                  <SettingsIcon className="profile-popover__row-icon" size={18} strokeWidth={1.9} aria-hidden="true" />
                  <span className="profile-popover__row-label">{settingsLabel}</span>
                  <ChevronRight className="profile-popover__row-chevron" size={17} aria-hidden="true" />
                </Link>

                {otherViews.map((role) => (
                  <button
                    key={role}
                    type="button"
                    role="menuitem"
                    data-popover-row=""
                    className="profile-popover__row"
                    onClick={() => switchTo(role)}
                  >
                    <ArrowLeftRight className="profile-popover__row-icon" size={18} strokeWidth={1.9} aria-hidden="true" />
                    <span className="profile-popover__row-label">Switch to {role.toLowerCase()} view</span>
                    <ChevronRight className="profile-popover__row-chevron" size={17} aria-hidden="true" />
                  </button>
                ))}

                {isStudent && !accountTypes.includes("LIBRARIAN") && (
                  <Link
                    to={ROUTES.student.applyLibrarian}
                    role="menuitem"
                    data-popover-row=""
                    className="profile-popover__row"
                    onClick={() => setOpen(false)}
                  >
                    <BadgeCheck className="profile-popover__row-icon" size={18} strokeWidth={1.9} aria-hidden="true" />
                    <span className="profile-popover__row-label">Apply as librarian</span>
                    <ChevronRight className="profile-popover__row-chevron" size={17} aria-hidden="true" />
                  </Link>
                )}

                <button
                  type="button"
                  role="menuitem"
                  data-popover-row=""
                  className="profile-popover__row"
                  onClick={() => openModalFromPopover(setChangePasswordOpen)}
                >
                  <KeyRound className="profile-popover__row-icon" size={18} strokeWidth={1.9} aria-hidden="true" />
                  <span className="profile-popover__row-label">Change password</span>
                  <ChevronRight className="profile-popover__row-chevron" size={17} aria-hidden="true" />
                </button>

                {isStudent && (
                  <Link
                    to={ROUTES.student.profile}
                    role="menuitem"
                    data-popover-row=""
                    className="profile-popover__row"
                    onClick={() => setOpen(false)}
                  >
                    <User className="profile-popover__row-icon" size={18} strokeWidth={1.9} aria-hidden="true" />
                    <span className="profile-popover__row-label">Open full profile</span>
                    <ChevronRight className="profile-popover__row-chevron" size={17} aria-hidden="true" />
                  </Link>
                )}
              </div>

              <hr className="profile-popover__divider" />

              <div className="profile-popover__list" role="menu" aria-label="Session">
                <button
                  type="button"
                  role="menuitem"
                  data-popover-row=""
                  className="profile-popover__row profile-popover__row--danger"
                  disabled={signingOut}
                  onClick={() => openModalFromPopover(setSignOutConfirmOpen)}
                >
                  <LogOut className="profile-popover__row-icon" size={18} strokeWidth={1.9} aria-hidden="true" />
                  <span className="profile-popover__row-label">Sign out</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {editProfileOpen && (
        <EditProfileModal
          user={user}
          onClose={() => setEditProfileOpen(false)}
        />
      )}
      {photoModalOpen && (
        <ProfilePhotoModal
          name={user.displayName}
          photoUrl={user.avatarUrl}
          onClose={() => setPhotoModalOpen(false)}
        />
      )}
      {isStudent && editInterestsOpen && (
        <InterestsPicker
          key={`popover-interests-${interests?.map((i) => i.id).join("-") ?? ""}`}
          mode="edit"
          initialSelection={interests?.map((i) => i.id) ?? []}
          onClose={() => setEditInterestsOpen(false)}
        />
      )}
      {changePasswordOpen && (
        <ChangePasswordModal onClose={() => setChangePasswordOpen(false)} />
      )}
      {signOutConfirmOpen && (
        <ConfirmDialog
          title="Sign out?"
          message="You will be signed out of this session and returned to the login page."
          confirmLabel="Sign out"
          variant="destructive"
          loading={signingOut}
          onClose={() => setSignOutConfirmOpen(false)}
          onConfirm={performSignOut}
        />
      )}
    </>
  );
}
