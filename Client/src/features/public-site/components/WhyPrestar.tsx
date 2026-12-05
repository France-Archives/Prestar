import { Check, FileText } from "lucide-react";
import "../styles/landing.css";

/* Each point shows a small piece of the real PRESTAR interface (sample data) instead of an icon. */

function PickupPreview() {
  return (
    <div className="why-ui why-ui--pickup">
      <span className="why-ui__title">Welcome to the Universe</span>
      <span className="why-ui__pill">Ready for pickup</span>
      <div className="why-ui__days" aria-hidden="true">
        <i className="is-on" /><i /><i />
      </div>
      <span className="why-ui__meta">3 days left to pick up</span>
    </div>
  );
}

function QueuePreview() {
  return (
    <ol className="why-ui why-ui--queue">
      <li className="is-you"><span>1</span>You · next in line</li>
      <li><span>2</span><i /></li>
      <li><span>3</span><i /></li>
    </ol>
  );
}

function CorPreview() {
  return (
    <div className="why-ui why-ui--cor">
      <FileText size={22} strokeWidth={1.6} aria-hidden="true" />
      <div>
        <span className="why-ui__title">COR · 1st Semester</span>
        <span className="why-ui__ok"><Check size={14} strokeWidth={2.5} aria-hidden="true" /> Verified</span>
      </div>
    </div>
  );
}

function ShelfPreview() {
  return (
    <div className="why-ui why-ui--shelf">
      <div className="why-ui__spines" aria-hidden="true">
        {[62, 78, 70, 88, 66, 80, 72].map((h, i) => (
          <i key={i} className={i === 3 ? "is-on" : undefined} style={{ height: `${h}%` }} />
        ))}
      </div>
      <span className="why-ui__meta">Shelf location · Row C, 2nd floor</span>
    </div>
  );
}

const POINTS = [
  { preview: PickupPreview, title: "Request online, collect at the counter", text: "Browse live holdings between lectures. Once requested, circulation librarians hold the title for you with a 3-day pickup window." },
  { preview: QueuePreview, title: "A fair reservation queue", text: "When copies are out, join the waitlist. As soon as a book is returned, PRESTAR holds it for the next student in line." },
  { preview: CorPreview, title: "COR checked once a term", text: "Upload your Certificate of Registration once each semester so borrowing stays with enrolled students." },
  { preview: ShelfPreview, title: "Every copy has a shelf", text: "Each copy is mapped to its shelf, so students and librarians find books without hunting the stacks." },
];

export default function WhyPrestar() {
  return (
    <section id="why-prestar" className="land-section why-section" aria-labelledby="why-title">
      <div className="land-container why-v2">
        <div className="why-v2__head">
          <h2 id="why-title" className="land-title">Built for academic productivity</h2>
          <p className="land-subtitle">
            Fewer counter lines, no missing shelf copies, and less registration friction.
          </p>
        </div>

        <ul className="why-v2__cards">
          {POINTS.map(({ preview: Preview, title, text }) => (
            <li key={title} className="why-v2__card">
              <div className="why-v2__stage" aria-hidden="true">
                <Preview />
              </div>
              <h3>{title}</h3>
              <p>{text}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
