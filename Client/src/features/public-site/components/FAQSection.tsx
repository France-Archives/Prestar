import { useState } from "react";
import { motion, AnimatePresence, MotionConfig } from "motion/react";
import "../styles/landing.css";

interface FAQItem { question: string; answer: string; }

const FAQS: FAQItem[] = [
  { question: "How do I borrow a book?",                    answer: "Register with your campus email, upload your semester COR for staff verification, then request up to 10 books online and pick them up at the counter within 3 days." },
  { question: "What is a COR and why do I need it?",        answer: "The Certificate of Registration confirms your active enrollment, ensuring borrowing privileges remain reserved for enrolled students in good standing." },
  { question: "What happens when a book is unavailable?",   answer: "Join the waitlist (first come, first served). The moment a copy is returned, PRESTAR holds it for you at the circulation desk for 3 days." },
  { question: "How does the renewal process work?",          answer: "Request 1 extension online from 'My books' before your due date. Renewals approve automatically if no student is waiting in line." },
  { question: "When do penalties apply?",                   answer: "No daily late fees. Damage or lost penalties set by the library (by default ₱100 minor, ₱200 major; a lost book costs its price, ₱500 by default) apply only when assessed, payable in cash at the counter." },
  { question: "Can I cancel a request or waitlist spot?",   answer: "Yes, absolutely. You can cancel pending pickup requests or leave a waiting list anytime from 'My books' with zero penalty." },
];

export default function FAQSection() {
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const toggle = (idx: number) => setOpenIndex(curr => curr === idx ? null : idx);

  return (
    <section className="land-section faq-section" aria-labelledby="faq-title">
      <MotionConfig reducedMotion="user">
        <div className="land-container faq-v2">
          <div className="faq-v2__intro">
            <h2 id="faq-title" className="land-title">Frequently asked questions</h2>
            <p className="land-subtitle">Everything you need to know about borrowing privileges, semester registration, and circulation policies.</p>
          </div>

          <div className="faq-list">
            {FAQS.map((faq, idx) => {
              const isOpen = openIndex === idx;
              return (
                <div key={faq.question} className={`faq-item${isOpen ? " faq-item--open" : ""}`}>
                  <h3 className="faq-q">
                    <button
                      type="button"
                      id={`faq-q-${idx}`}
                      className="faq-trigger"
                      onClick={() => toggle(idx)}
                      aria-expanded={isOpen}
                      aria-controls={`faq-answer-${idx}`}
                    >
                      <span>{faq.question}</span>
                      {/* plus whose upright bar folds flat into a minus when open */}
                      <span className="faq-icon" aria-hidden="true"><span /><span /></span>
                    </button>
                  </h3>

                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        id={`faq-answer-${idx}`}
                        role="region"
                        aria-labelledby={`faq-q-${idx}`}
                        initial={{ height: 0 }}
                        animate={{ height: "auto", transition: { duration: 0.34, ease: [0.16, 1, 0.3, 1] } }}
                        exit={{ height: 0, transition: { duration: 0.22, ease: [0.4, 0, 0.2, 1] } }}
                        style={{ overflow: "hidden" }}
                      >
                        <motion.div
                          className="faq-answer"
                          initial={{ opacity: 0, y: -6 }}
                          animate={{ opacity: 1, y: 0, transition: { duration: 0.3, delay: 0.06, ease: [0.16, 1, 0.3, 1] } }}
                          exit={{ opacity: 0, transition: { duration: 0.12 } }}
                        >
                          <p>{faq.answer}</p>
                        </motion.div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        </div>
      </MotionConfig>
    </section>
  );
}
