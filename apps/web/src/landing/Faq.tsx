import { useId, useRef, useState, type KeyboardEvent } from "react";
import { COPY } from "../copy";

const F = COPY.landing.faq;

/**
 * Questions and answers as an accordion: each question is a button with
 * aria-expanded and aria-controls, one answer is open at a time, and the
 * arrow keys, Home and End move between questions. A closed answer is
 * visibility: hidden, so it is neither read nor tabbed into. The height
 * eases open in CSS and does not move under prefers-reduced-motion.
 */
export function Faq() {
  const [open, setOpen] = useState<number | null>(null);
  const base = useId();
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  const onKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const last = F.items.length - 1;
    const to = e.key === "ArrowDown" ? (i === last ? 0 : i + 1) : e.key === "ArrowUp" ? (i === 0 ? last : i - 1) : e.key === "Home" ? 0 : e.key === "End" ? last : null;
    if (to === null) return;
    e.preventDefault();
    buttons.current[to]?.focus();
  };

  return (
    <section id="faq" className="chapter faq" aria-labelledby={`${base}title`}>
      <div className="aside">
        <div className="num">{F.num}</div>
      </div>
      <div>
        <h2 id={`${base}title`}>{F.title}</h2>
        <ul className="faq-list">
          {F.items.map((item, i) => {
            const isOpen = open === i;
            return (
              <li key={item.q} className={isOpen ? "faq-item open" : "faq-item"}>
                <h3>
                  <button
                    ref={(el) => {
                      buttons.current[i] = el;
                    }}
                    type="button"
                    className="faq-q"
                    id={`${base}q${i}`}
                    aria-expanded={isOpen}
                    aria-controls={`${base}a${i}`}
                    onClick={() => setOpen(isOpen ? null : i)}
                    onKeyDown={(e) => onKey(e, i)}
                  >
                    {item.q}
                    <span className="faq-icon" aria-hidden="true" />
                  </button>
                </h3>
                <div className="faq-panel" id={`${base}a${i}`}>
                  <div>
                    <p>{item.a}</p>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
