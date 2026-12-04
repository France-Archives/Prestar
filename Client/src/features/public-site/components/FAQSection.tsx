import React, { useState, useCallback } from "react";
import { Plus } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { useScreenEnter } from "@/hooks/useScreenEnter";
import { animTo, fadeIn } from "@/lib/motion";
import "../styles/landing.css";

interface FAQItem { question: string; answer: string; }

const FAQS: FAQItem[] = [
  { question: "How do I borrow a book?",                    answer: "Register with your campus email, upload your semester COR for staff verification, then request up to 10 books online and pick them up at the counter within 3 days." },
  { question: "What is a COR and why do I need it?",        answer: "The Certificate of Registration confirms your active enrollment, ensuring borrowing privileges remain reserved for enrolled students in good standing." },
  { question: "What happens when a book is unavailable?",   answer: "Join the automated FIFO waitlist. The moment a copy is returned, PRESTAR holds it for you at the circulation desk for 3 days." },
  { question: "How does the renewal process work?",          answer: "Request 1 extension online from 'My books' before your due date. Renewals approve automatically if no student is waiting in line." },
  { question: "When do penalties apply?",                   answer: "No daily late fees. Damage or lost penalties set by the library (by default ₱100 minor, ₱200 major; a lost book costs its price, ₱500 by default) apply only when assessed, payable in cash at the counter." },
  { question: "Can I cancel a request or waitlist spot?",   answer: "Yes, absolutely. You can cancel pending pickup requests or leave a waiting list anytime from 'My books' with zero penalty." },
];

export default function FAQSection() {
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const toggle = (idx: number) => setOpenIndex(curr => curr === idx ? null : idx);

  const sectionRef = useScreenEnter(
    useCallback(async (el: HTMLElement, reduced: boolean) => {
      const heading = el.querySelector<HTMLElement>(".land-header");
      const items   = el.querySelectorAll<HTMLElement>(".faq-item");

      if (heading) { heading.style.opacity = "0"; heading.style.transform = "translateY(18px)"; }
      Array.from(items).forEach(i => { i.style.opacity = "0"; i.style.transform = "translateY(16px)"; });

      if (reduced) {
        if (heading) fadeIn(heading, 0);
        Array.from(items).forEach((i, idx) => fadeIn(i, idx * 0.06));
        return;
      }

      // Heading first
      if (heading) await animTo(heading, { opacity: 1, transform: "none" }, { duration: 0.5, delay: 0.05 });

      // Items one by one
      for (let i = 0; i < items.length; i++) {
        animTo(items[i], { opacity: 1, transform: "none" }, { duration: 0.48, delay: i * 0.09 });
      }
    }, []),
    0.5
  );

  return (
    <section
      className="land-section faq-section"
      aria-label="Frequently Asked Questions"
      ref={el => { (sectionRef as React.MutableRefObject<HTMLElement | null>).current = el; }}
    >
      <div className="land-container">
        <div className="land-header" style={{ opacity: 0, transform: "translateY(18px)" }}>
          <h2 className="land-title">Frequently Asked <em>Questions</em></h2>
          <p className="land-subtitle">Everything you need to know about borrowing privileges, semester registration, and circulation policies.</p>
        </div>

        <div className="faq-list">
          {FAQS.map((faq, idx) => {
            const isOpen = openIndex === idx;
            return (
              <div
                key={faq.question}
                className={`faq-item${isOpen ? " faq-item--open" : ""}`}
                style={{ opacity: 0, transform: "translateY(16px)" }}
              >
                <button
                  type="button"
                  className="faq-trigger"
                  onClick={() => toggle(idx)}
                  aria-expanded={isOpen}
                  aria-controls={`faq-answer-${idx}`}
                >
                  <span>{faq.question}</span>
                  <span className="faq-icon" aria-hidden="true"><Plus size={18} /></span>
                </button>

                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.div
                      id={`faq-answer-${idx}`}
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
                      style={{ overflow: "hidden" }}
                    >
                      <div className="faq-answer"><p>{faq.answer}</p></div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
