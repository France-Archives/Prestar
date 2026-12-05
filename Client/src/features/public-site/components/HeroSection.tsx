import { type CSSProperties, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { ROUTES } from "@/app/routeConfig";
import { listPublicCovers, type PublicCover } from "@/services/booksService";
import "../styles/landing.css";

// Used only when the catalog's covers can't be loaded.
const FALLBACK_BOOKS = [
  { id: "b1", title: "Clean Architecture",            tone: "#0b3d32" },
  { id: "b2", title: "The Design of Everyday Things", tone: "#1a5c48" },
  { id: "b3", title: "Structure and Interpretation",  tone: "#335c67" },
];

const FAN_SIZE = 5;

/** Five real covers fanned out, the middle one in front. */
function CoverFan({ covers }: { covers: PublicCover[] }) {
  const mid = (covers.length - 1) / 2;
  return (
    <ul className="hero-fan" aria-label="Books in the library">
      {covers.map((c, i) => {
        const offset = i - mid;
        const depth = Math.abs(offset);
        return (
          <li
            key={c.id}
            className="hero-fan__item"
            style={{ "--x": offset, "--depth": depth, "--order": i, zIndex: 10 - depth } as CSSProperties}
          >
            <Link to={ROUTES.login} className="hero-fan__cover" aria-label={`${c.title}: log in to request it`}>
              <img src={c.coverUrl} alt="" loading="eager" />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function FallbackBooks() {
  return (
    <div className="hero-books-stage" aria-hidden="true">
      {FALLBACK_BOOKS.map((b) => (
        <div key={b.id} className="book3d-wrapper" style={{ "--book-tone": b.tone } as CSSProperties}>
          <div className="book3d">
            <div className="book3d__face book3d__front">
              <div className="book3d__front-rule" />
              <div className="book3d__front-title">{b.title}</div>
            </div>
            <div className="book3d__face book3d__back" />
            <div className="book3d__spine">
              <span className="book3d__spine-text">{b.title}</span>
            </div>
            <div className="book3d__pages" />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function HeroSection() {
  const [covers, setCovers] = useState<PublicCover[] | null>(null);
  const [broken, setBroken] = useState<string[]>([]);

  useEffect(() => {
    let live = true;
    listPublicCovers()
      .then((c) => live && setCovers(c))
      .catch(() => live && setCovers([]));
    return () => {
      live = false;
    };
  }, []);

  // Drop covers whose image fails to load (checked before they join the fan, so the fan never has a hole).
  useEffect(() => {
    covers?.forEach((c) => {
      const img = new Image();
      img.onerror = () => setBroken((b) => (b.includes(c.id) ? b : [...b, c.id]));
      img.src = c.coverUrl;
    });
  }, [covers]);

  const fan = (covers ?? []).filter((c) => !broken.includes(c.id)).slice(0, FAN_SIZE);

  return (
    <section className="hero-wrap" aria-label="Hero">
      <div className="land-container">
        <div className="hero-grid">
          <div className="hero-content">
            <h1 className="hero-headline">
              <span className="hero-headline__line">Find it.</span>
              <span className="hero-headline__line">Request it.</span>
              <span className="hero-headline__line">Pick it up.</span>
            </h1>

            <p className="hero-lead">
              The unified library borrowing portal for enrolled students.
              Check live catalog holdings, request high-demand textbooks, and enjoy
              streamlined counter pickups within 3 days.
            </p>

            <div className="hero-actions">
              <Link to={ROUTES.signup} className="hero-btn-primary" aria-label="Create a student account">
                <span>Create a student account</span>
                <ArrowRight size={18} className="hero-btn-primary__arrow" aria-hidden="true" />
              </Link>
              <a href="#snap-how" className="hero-btn-secondary" aria-label="See how it works">See how it works</a>
            </div>
          </div>

          <div className="hero-visual">
            {covers === null ? null : fan.length >= 3 ? <CoverFan covers={fan} /> : <FallbackBooks />}
          </div>
        </div>
      </div>
    </section>
  );
}
