import { Link } from "react-router-dom";
import Logo from "@/components/common/Logo";
import { ROUTES } from "@/app/routeConfig";

export default function PublicFooter() {
  return (
    <footer className="public-footer border-t border-line bg-forest text-cream">
      <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-8">
        <div className="flex items-center gap-3">
          {/* Cream chip so the logo stays readable on the dark green footer. */}
          <Link to={ROUTES.home} className="inline-flex rounded-lg bg-cream px-2.5 py-1" aria-label="PRESTAR home" style={{ textDecoration: "none" }}>
            <Logo height={24} />
          </Link>
          <p className="text-xs opacity-80">Online library borrowing system.</p>
        </div>
        <div className="text-xs text-cream/70">
          © 2026 PRESTAR. All rights reserved.
        </div>
        <nav className="flex flex-wrap gap-4 text-xs" aria-label="Footer">
          <Link to={ROUTES.contact} style={{ color: "inherit" }}>Contact Desk</Link>
          <Link to={ROUTES.terms} style={{ color: "inherit" }}>Borrowing Terms</Link>
          <Link to={ROUTES.privacy} style={{ color: "inherit" }}>Privacy</Link>
        </nav>
      </div>
    </footer>
  );
}