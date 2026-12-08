import { useEffect, useRef, useState, type FormEvent, type RefObject } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { BookCopy, Menu, Search, X } from "lucide-react";
import logoSrc from "@/assets/images/prestar-logo.png";
import SearchInput from "@/components/forms/SearchInput";
import { ROUTES, homePathFor } from "@/app/routeConfig";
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

// Student pages whose own data the header search filters (live, via ?q=).
const LIVE_SEARCH: Record<string, string> = {
  [ROUTES.student.books]: "Search books by title, author or ISBN…",
  [ROUTES.student.borrowings]: "Search my books…",
  [ROUTES.student.requests]: "Search my requests…",
  [ROUTES.student.reservations]: "Search my reservations…",
  [ROUTES.student.renewals]: "Search my renewals…",
  [ROUTES.student.history]: "Search my borrowing history…",
};

function isMacPlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
}

/** Filters the CURRENT page. The page itself reads ?q= and applies it to its own data. */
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

/** Dashboard / book details: there is no list to filter here, so search the catalog. */
function CatalogSearch({
  inputRef,
  shortcutLabel,
}: {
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
        placeholder="Search books…"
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

export default function AppNavbar({ collapsed, drawerOpen, isDesktop, onToggleMenu }: AppNavbarProps) {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const { items: borrowListItems } = useBorrowList();
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const desktopSearchRef = useRef<HTMLInputElement | null>(null);
  const mobileSearchRef = useRef<HTMLInputElement | null>(null);

  const isStudent = user?.role === "STUDENT";
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  const livePlaceholder = isStudent ? LIVE_SEARCH[path] : undefined;
  const catalogSearch = isStudent && !livePlaceholder && (path === ROUTES.student.dashboard || path.startsWith(`${ROUTES.student.books}/`));
  const hasSearch = Boolean(user && (livePlaceholder || catalogSearch));
  const shortcutLabel = isMacPlatform() ? "⌘ K" : "Ctrl K";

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

  // Global Ctrl+K / Cmd+K focuses search; Escape blurs search or closes mobile search overlay
  useEffect(() => {
    if (!hasSearch) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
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
  }, [hasSearch, isDesktop, mobileSearchOpen]);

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
              <img src={logoSrc} alt="" />
            </span>
          </Link>
          {!isStudent && (
            <span className="badge badge-neutral">{user.role}</span>
          )}
        </div>

        {/* Center cell: Centered relative to whole page width */}
        <div className="app-header__center">
          {hasSearch ? (
            isDesktop ? (
              livePlaceholder ? (
                <LiveSearch key={path} placeholder={livePlaceholder} inputRef={desktopSearchRef} shortcutLabel={shortcutLabel} />
              ) : (
                <CatalogSearch key={path} inputRef={desktopSearchRef} shortcutLabel={shortcutLabel} />
              )
            ) : (
              <button
                type="button"
                className="app-header__icon-btn"
                aria-label="Open search"
                onClick={() => setMobileSearchOpen(true)}
              >
                <Search size={20} strokeWidth={1.8} aria-hidden="true" />
              </button>
            )
          ) : null}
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

      {/* Mobile search overlay */}
      {hasSearch && !isDesktop && mobileSearchOpen && (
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
            {livePlaceholder ? (
              <LiveSearch key={`overlay-${path}`} placeholder={livePlaceholder} inputRef={mobileSearchRef} />
            ) : (
              <CatalogSearch key={`overlay-${path}`} inputRef={mobileSearchRef} />
            )}
          </div>
        </div>
      )}
    </header>
  );
}
