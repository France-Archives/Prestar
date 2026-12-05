import { useEffect, useRef } from "react";
import { BookOpen, FileText, Landmark, RefreshCw } from "lucide-react";
import "../styles/landing.css";

const STEPS = [
  { icon: FileText, title: "Sign up & upload COR", text: "Register your student account and upload your semester Certificate of Registration (COR) for staff verification." },
  { icon: BookOpen, title: "Request a book", text: "Search the catalog and place a request: borrow up to 10 active titles, or join the waitlist if copies are out." },
  { icon: Landmark, title: "Pick up within 3 days", text: "Once approved, collect your held book at the library counter within the 3-day pickup window." },
  { icon: RefreshCw, title: "Return or renew", text: "Renew once online before your due date if no one is waiting, or return the book at the desk." },
];

/** Where the line's tip sits, as a share of the viewport height: a step lights up when it scrolls past this point. */
const TIP = 0.6;

export default function HowItWorks() {
  const railRef = useRef<HTMLDivElement>(null);
  const fillRef = useRef<HTMLDivElement>(null);
  const stepRefs = useRef<(HTMLLIElement | null)[]>([]);

  // The line follows the scroll: it grows as you scroll down and shrinks as you scroll back up.
  useEffect(() => {
    const rail = railRef.current;
    const fill = fillRef.current;
    if (!rail || !fill) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;

    const update = () => {
      frame = 0;
      const r = rail.getBoundingClientRect();
      const tip = still ? Infinity : window.innerHeight * TIP;
      const p = Math.min(1, Math.max(0, (tip - r.top) / r.height));
      fill.style.transform = `scaleY(${p})`;
      stepRefs.current.forEach((li) => {
        const node = li?.firstElementChild;
        if (!li || !node) return;
        const n = node.getBoundingClientRect();
        li.classList.toggle("is-on", n.top + n.height / 2 <= tip);
      });
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };

    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  return (
    <section id="how-it-works" className="land-section how-section" aria-labelledby="how-title">
      <div className="land-container how-v2">
        <div className="how-v2__intro">
          <h2 id="how-title" className="land-title land-title--light">How borrowing works</h2>
          <p className="land-subtitle land-subtitle--light">
            From finding a book online to picking it up at the counter, in four steps.
          </p>
        </div>

        <div className="how-v2__timeline">
          <div ref={railRef} className="how-v2__rail" aria-hidden="true">
            <div ref={fillRef} className="how-v2__rail-fill" />
          </div>
          <ol className="how-v2__steps">
            {STEPS.map(({ icon: Icon, title, text }, i) => (
              <li key={title} ref={(el) => { stepRefs.current[i] = el; }} className="how-v2__step">
                <span className="how-v2__node" aria-hidden="true">
                  <Icon size={20} strokeWidth={1.75} />
                </span>
                <div className="how-v2__body">
                  <span className="how-v2__label">Step {i + 1}</span>
                  <h3>{title}</h3>
                  <p>{text}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
