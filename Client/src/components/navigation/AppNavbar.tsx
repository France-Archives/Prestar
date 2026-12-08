import { useCallback, useEffect, useRef, useState, type FormEvent, type RefObject } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { BookCopy, Menu, Search, X } from "lucide-react";
import logoSrc from "@/assets/images/prestar-logo.png";
import SearchInput from "@/components/forms/SearchInput";
import { ROUTES, getHeaderSearchConfig, homePathFor } from "@/app/routeConfig";
import { useAuth } from "@/hooks/useAuth";
import { useBorrowList } from "@/context/BorrowListContext";
import { useSearchTerm } from "@/hooks/useSearchTerm";
import NotificationBell from "./NotificationBell";
import UserMenu from "./UserMenu";

interface AppNavbarProps {
  collapsed: boolean;
  drawerOpen: boolean;
  isDesktop: boolean;
  onToggleMenu: () => void; // desktop: collapse/expand the rail. mobile: open/close the drawer.
}

function isMacPlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
}

/** Finds the first visible, enabled in-page search input inside `.app-main`. */
function findInPageSearchInput(): HTMLInputElement | null {
  if (typeof document === "undefined") return null;
  const inputs = document.querySelectorAll<HTMLInputElement>('.app-main input[type="search"]:not([disabled])');
  for (const input of inputs) {
    if (input.offsetParent !== null) return input;
  }
  return null;
}

/** State (a) live: filters the CURRENT page via ?q=. */
function LiveSearch({
  placeholder,
  inputRef,
  shortcutLabel,
}: {
  placeholder: string;
  inputRef?: RefObject<HTMLInputElement | null>;
  shortcutLabel?: string;
}) {
  const [term, setTerm] = useSearchTerm();
  return (
    <div className="app-search" role="search">
      <Search className="app-search-icon" aria-hidden="true" />
      <SearchInput
        value={term}
        onChange={setTerm}
        placeholder={placeholder}
        label={placeholder}
        inputRef={inputRef}
      />
      {shortcutLabel && (
        <kbd className="app-search-kbd" aria-hidden="true">
          {shortcutLabel}
        </kbd>
      )}
    </div>
  );
}

/** State (a) catalog: submits to /app/books?q=... from dashboard / book details. */
function CatalogSearch({
  placeholder,
  inputRef,
  shortcutLabel,
}: {
  placeholder: string;
  inputRef?: RefObject<HTMLInputElement | null>;
  shortcutLabel?: string;
}) {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    navigate(q ? `${ROUTES.student.books}?q=${encodeURIComponent(q)}` : ROUTES.student.books);
  };
  return (
    <form className="app-search" role="search" onSubmit={submit}>
      <Search className="app-search-icon" aria-hidden="true" />
      <input
        ref={inputRef}
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={placeholder}
        aria-label="Search books"
      />
      {shortcutLabel && (
        <kbd className="app-search-kbd" aria-hidden="true">
          {shortcutLabel}
        </kbd>
      )}
    </form>
  );
}

/** State (b): header bar focuses the current page's existing in-page search input. */
function PageSearchProxy({
  placeholder,
  shortcutLabel,
  onFocusPageSearch,
}: {
  placeholder: string;
  shortcutLabel?: string;
  onFocusPageSearch: () => void;
}) {
  return (
    <div className="app-search app-search--proxy" role="search">
      <Search className="app-search-icon" aria-hidden="true" />
      <input
        type="search"
        readOnly
        value=""
        placeholder={placeholder}
        aria-label="Jump to search on this page"
        onClick={onFocusPageSearch}
        onFocus={(e) => {
          e.currentTarget.blur();
          onFocusPageSearch();
        }}
      />
      {shortcutLabel && (
        <kbd className="app-search-kbd" aria-hidden="true">
          {shortcutLabel}
        </kbd>
      )}
    </div>
  );
}

/** State (c): disabled search bar keeping the header layout stable on pages with nothing to search. */
function DisabledSearch({ placeholder }: { placeholder: string }) {
  return (
    <div className="app-search app-search--disabled" role="search">
      <Search className="app-search-icon" aria-hidden="true" />
      <input
        type="search"
        disabled
        aria-disabled="true"
        value=""
        placeholder={placeholder}
        aria-label={placeholder}
      />
    </div>
  );
}

export default function AppNavbar({ collapsed, drawerOpen, isDesktop, onToggleMenu }: AppNavbarProps) {
  const { user } = useAuth();
  const { pathname, search } = useLocation();
  const { items: borrowListItems } = useBorrowList();
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [hasPageInput, setHasPageInput] = useState(false);
  const desktopSearchRef = useRef<HTMLInputElement | null>(null);
  const mobileSearchRef = useRef<HTMLInputElement | null>(null);

  const isStudent = user?.role === "STUDENT";
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  const routeConfig = getHeaderSearchConfig(path, user?.role);
  const shortcutLabel = isMacPlatform() ? "⌘ K" : "Ctrl K";

  // For state "b" routes, verify whether an in-page search input is currently mounted; otherwise fall back to state "c".
  useEffect(() => {
    if (routeConfig.state !== "b") {
      setHasPageInput(false);
      return;
    }
    let timer = 0;
    const check = () => {
      timer = 0;
      const found = Boolean(findInPageSearchInput());
      setHasPageInput((prev) => (prev === found ? prev : found));
    };
    const scheduleCheck = () => {
      if (timer) return;
      timer = window.setTimeout(check, 100);
    };
    check();
    const main = document.querySelector(".app-main");
    if (!main) return;
    const observer = new MutationObserver(scheduleCheck);
    observer.observe(main, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled", "hidden", "class"] });
    return () => {
      if (timer) window.clearTimeout(timer);
      observer.disconnect();
    };
  }, [routeConfig.state, pathname, search]);

  const effectiveConfig = routeConfig.state === "b" && !hasPageInput
    ? ({ state: "c", placeholder: "Nothing to search on this page" } as const)
    : routeConfig;

  const focusInPageSearch = useCallback(() => {
    const target = findInPageSearchInput();
    if (!target) return;
    target.scrollIntoView({ block: "center" });
    target.focus();
    target.select();
  }, []);

  // Close mobile search on route change or when switching to desktop
  useEffect(() => {
    setMobileSearchOpen(false);
  }, [pathname, isDesktop]);

  // Focus mobile search input when overlay opens
  useEffect(() => {
    if (mobileSearchOpen) {
      mobileSearchRef.current?.focus();
    }
  }, [mobileSearchOpen]);

  // Global Ctrl+K / Cmd+K focuses header search (state a) or in-page search (state b); does nothing in state c.
  useEffect(() => {
    if (effectiveConfig.state === "c") return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (effectiveConfig.state === "b") {
          focusInPageSearch();
          return;
        }
        if (isDesktop) {
          desktopSearchRef.current?.focus();
          desktopSearchRef.current?.select();
        } else {
          setMobileSearchOpen(true);
        }
        return;
      }
      if (e.key === "Escape") {
        if (mobileSearchOpen) {
          setMobileSearchOpen(false);
          return;
        }
        if (desktopSearchRef.current && document.activeElement === desktopSearchRef.current) {
          desktopSearchRef.current.blur();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [effectiveConfig.state, focusInPageSearch, isDesktop, mobileSearchOpen]);

  if (!user) return null;

  const borrowListCount = borrowListItems.length;
  const menuLabel = !isDesktop ? (drawerOpen ? "Close menu" : "Open menu") : collapsed ? "Expand sidebar" : "Collapse sidebar";

  return (
    <header className="app-header">
      <div className="app-header__inner">
        {/* Left cell: Burger + Logo + Role badge */}
        <div className="app-header__lead">
          <button
            type="button"
            className="app-header__burger"
            aria-label={menuLabel}
            aria-expanded={isDesktop ? !collapsed : drawerOpen}
            aria-controls="app-sidebar"
            onClick={onToggleMenu}
          >
            <Menu size={22} strokeWidth={1.9} aria-hidden="true" />
          </button>
          <Link to={homePathFor(user)} className="app-header__brand" aria-label="PRESTAR home">
            <span className="app-brand-art">
              <img src={logoSrc} alt="" width={125} height={57} decoding="async" />
            </span>
          </Link>
          {!isStudent && (
            <span className="badge badge-neutral">{user.role}</span>
          )}
        </div>

        {/* Center cell: Centered relative to whole page width — always present across all roles */}
        <div className="app-header__center">
          {isDesktop ? (
            effectiveConfig.state === "a" ? (
              effectiveConfig.mode === "live" ? (
                <LiveSearch key={path} placeholder={effectiveConfig.placeholder} inputRef={desktopSearchRef} shortcutLabel={shortcutLabel} />
              ) : (
                <CatalogSearch key={path} placeholder={effectiveConfig.placeholder} inputRef={desktopSearchRef} shortcutLabel={shortcutLabel} />
              )
            ) : effectiveConfig.state === "b" ? (
              <PageSearchProxy
                key={path}
                placeholder={effectiveConfig.placeholder}
                shortcutLabel={shortcutLabel}
                onFocusPageSearch={focusInPageSearch}
              />
            ) : (
              <DisabledSearch placeholder={effectiveConfig.placeholder} />
            )
          ) : effectiveConfig.state === "c" ? (
            <button
              type="button"
              className="app-header__icon-btn app-header__icon-btn--disabled"
              disabled
              aria-disabled="true"
              aria-label={effectiveConfig.placeholder}
            >
              <Search size={20} strokeWidth={1.8} aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              className="app-header__icon-btn"
              aria-label={effectiveConfig.state === "b" ? "Jump to search on this page" : "Open search"}
              onClick={() => (effectiveConfig.state === "b" ? focusInPageSearch() : setMobileSearchOpen(true))}
            >
              <Search size={20} strokeWidth={1.8} aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Right cell: Notifications + Borrow list + Profile */}
        <div className="app-header__end">
          <NotificationBell />
          {isStudent && (
            <Link
              to={ROUTES.student.borrowList}
              aria-label={borrowListCount > 0 ? `My Borrow List, ${borrowListCount} item${borrowListCount === 1 ? "" : "s"}` : "My Borrow List"}
              title="My Borrow List"
              className="app-header__icon-btn"
            >
              <BookCopy size={20} strokeWidth={1.8} aria-hidden="true" />
              {borrowListCount > 0 && (
                <b className="absolute -right-0.5 -top-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-amber px-1 text-[10px] font-bold leading-none text-forest-deep">
                  {borrowListCount > 99 ? "99+" : borrowListCount}
                </b>
              )}
            </Link>
          )}
          <UserMenu />
        </div>
      </div>

      {/* Mobile search overlay (state a only) */}
      {effectiveConfig.state === "a" && !isDesktop && mobileSearchOpen && (
        <div className="app-header__search-overlay" role="dialog" aria-modal="true" aria-label="Search">
          <button
            type="button"
            className="app-header__burger"
            style={{ marginLeft: 0 }}
            aria-label="Close search"
            onClick={() => setMobileSearchOpen(false)}
          >
            <X size={20} strokeWidth={1.9} aria-hidden="true" />
          </button>
          <div className="app-header__search-overlay-input">
            {effectiveConfig.mode === "live" ? (
              <LiveSearch key={`overlay-${path}`} placeholder={effectiveConfig.placeholder} inputRef={mobileSearchRef} />
            ) : (
              <CatalogSearch key={`overlay-${path}`} placeholder={effectiveConfig.placeholder} inputRef={mobileSearchRef} />
            )}
          </div>
        </div>
      )}
    </header>
  );
}
