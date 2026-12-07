import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { COPY } from "../copy";
import { GetStarted } from "../ui/GetStarted";
import { IlloCheckIn, IlloDesk, IlloHandover, IlloMind, IlloSeal } from "../ui/Illustrations";
import { Loop } from "./Loop";
import { startScrollMotion } from "./scrollMotion";

const L = COPY.landing;

function Chapter({ num, title, art, className, children }: { num: string; title: string; art?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={className ? `chapter ${className}` : "chapter"} aria-label={title}>
      <div className="aside reveal">
        <div className="num">{num}</div>
        {art && <div className="disc">{art}</div>}
      </div>
      <div className="reveal">
        <SplitHeading text={title} />
        {children}
      </div>
    </section>
  );
}

const REDUCED = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * A heading that reveals line by line. Until it comes within half a screen it
 * is plain words; then it measures where the browser broke the lines and
 * renders one box per line, so the reveal animates two or three boxes rather
 * than every word, and the measuring is spread out instead of all on load. It
 * measures again after the fonts load and when its width changes.
 */
function SplitHeading({ text }: { text: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  const [near, setNear] = useState(false);
  const [lines, setLines] = useState<string[] | null>(null);
  const words = text.split(" ");

  useLayoutEffect(() => {
    if (REDUCED || !near || lines || !ref.current) return;
    const found: string[][] = [];
    let top = Number.NaN;
    ref.current.querySelectorAll<HTMLElement>(".w").forEach((w) => {
      if (w.offsetTop !== top) {
        top = w.offsetTop;
        found.push([]);
      }
      found[found.length - 1]!.push(w.textContent ?? "");
    });
    setLines(found.map((l) => l.join(" ")));
  }, [near, lines]);

  useEffect(() => {
    const el = ref.current;
    if (REDUCED || !el) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setNear(true);
          io.disconnect();
        }
      },
      { rootMargin: "0px 0px 50% 0px" },
    );
    io.observe(el);
    let width = el.offsetWidth;
    let timer = 0;
    const onResize = () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (el.offsetWidth !== width) {
          width = el.offsetWidth;
          setLines(null);
        }
      }, 150);
    };
    window.addEventListener("resize", onResize, { passive: true });
    let live = true;
    void document.fonts?.ready.then(() => live && setLines((l) => (l ? null : l)));
    return () => {
      live = false;
      io.disconnect();
      window.removeEventListener("resize", onResize);
      clearTimeout(timer);
    };
  }, []);

  if (REDUCED) return <h2>{text}</h2>;
  return (
    <h2 className="split" ref={ref} aria-label={text}>
      {lines
        ? lines.map((l, i) => (
            <span key={i} className="line" aria-hidden="true" style={{ "--l": i } as CSSProperties}>
              {l}
            </span>
          ))
        : words.map((w, i) => (
            <span key={i} aria-hidden="true">
              <span className="w">{w}</span>
              {i < words.length - 1 ? " " : null}
            </span>
          ))}
    </h2>
  );
}

/** A price that counts up once when seen. The exact text is always in the page. */
function CountUp({ value }: { value: string }) {
  return (
    <b className="count" data-count={value}>
      <span className="count-final">{value}</span>
      <span className="count-live" aria-hidden="true">
        {value}
      </span>
    </b>
  );
}

/** Section 03: the hero's last move in small, a valuable passing from owner to heir. */
function Handover() {
  return (
    <div className="handover" role="img" aria-label={L.after.handover}>
      <svg className="hv-row" viewBox="0 0 520 40" aria-hidden="true">
        <circle className="hv-owner" cx="12" cy="20" r="6" />
        <line className="hv-rail" x1="30" y1="20" x2="478" y2="20" />
        <rect className="hv-valuable" x="456" y="13" width="14" height="14" rx="3" />
        <g className="hv-heir">
          <circle cx="500" cy="20" r="13" />
          <path d="M494 20.5 l4 4 l8 -9" />
        </g>
      </svg>
      <div className="ha-ends" aria-hidden="true">
        <span className="ha-label">{L.anim.from}</span>
        <span className="ha-label">{L.anim.to}</span>
      </div>
    </div>
  );
}

function Actions() {
  return (
    <p className="actions">
      <GetStarted className="button large" />
    </p>
  );
}

/** Before, the shift, after; then trust, price and the professional path. */
export function LandingPage() {
  const root = useRef<HTMLElement>(null);
  useEffect(() => (root.current ? startScrollMotion(root.current) : undefined), []);

  return (
    <main className="landing" ref={root}>
      <header className="hero">
        <div className="hero-text">
          <p className="eyebrow rise">{L.eyebrow}</p>
          <h1 className="rise d1">
            {L.title} <em>{L.titleEm}</em>
          </h1>
          <p className="lede rise d2">{L.lede}</p>
          <div className="hero-actions rise d3">
            <Actions />
          </div>
        </div>
        <div className="hero-visual windows">
          <figure className="window w-main">
            <Loop name="claim" label={L.windows.heirLabel} />
            <figcaption>{L.windows.heir}</figcaption>
          </figure>
          <figure className="window w-side">
            <Loop name="checkin" label={L.windows.ownerLabel} />
            <figcaption>{L.windows.owner}</figcaption>
          </figure>
        </div>
      </header>

      <div className="chapters">
        <div className="progress" aria-hidden="true">
          <div className="progress-fill" />
        </div>

        <Chapter num={L.before.num} title={L.before.title} art={<IlloMind />}>
          <p className="lede">{L.before.body}</p>
        </Chapter>

        <Chapter num={L.note.num} title={L.note.title}>
          <p className="lede">{L.note.body}</p>
          <figure className="note-card">
            <figcaption>{L.note.card.label}</figcaption>
            <blockquote>
              <p className="note-to">{L.note.card.to}</p>
              <p>{L.note.card.text}</p>
              <p className="note-from">{L.note.card.from}</p>
            </blockquote>
            <svg className="note-seal" viewBox="3.5 13.5 57 33" aria-hidden="true" focusable="false">
              <path d="M6 44 H12 C22 44 30 38 30 28 C30 20 24 16 19 16 C13 16 9 21 9 27 C9 37 18 44 28 44 H58" />
            </svg>
          </figure>
        </Chapter>

        <Chapter num={L.shift.num} title={L.shift.title} art={<IlloCheckIn />} className="band">
          <ol className="steps stagger">
            {L.shift.steps.map((s, i) => (
              <li key={s.k} style={{ "--i": i } as CSSProperties}>
                <span className="k">
                  {String(i + 1).padStart(2, "0")} {s.k}
                </span>
                <strong>{s.title}</strong>
                {s.body}
              </li>
            ))}
          </ol>
        </Chapter>

        <Chapter num={L.after.num} title={L.after.title} art={<IlloHandover />}>
          <p className="lede">{L.after.body}</p>
          <Handover />
        </Chapter>

        <Chapter num={L.trust.num} title={L.trust.title} art={<IlloSeal />}>
          <ul className="facts stagger">
            {L.trust.facts.map((f, i) => (
              <li key={f.b} style={{ "--i": i } as CSSProperties}>
                <b>{f.b}</b>
                <span>{f.t}</span>
              </li>
            ))}
          </ul>
        </Chapter>

        <Chapter num={L.pricing.num} title={L.pricing.title}>
          <div className="price">
            <div>
              <CountUp value={L.pricing.setup} />
              <span>{L.pricing.setupNote}</span>
            </div>
            <div>
              <CountUp value={L.pricing.yearly} />
              <span>{L.pricing.yearlyNote}</span>
            </div>
          </div>
          <p>{L.pricing.body}</p>
        </Chapter>

        <Chapter num={L.pros.num} title={L.pros.title} art={<IlloDesk />}>
          <p>{L.pros.body}</p>
        </Chapter>
      </div>

      <section className="chapter closing" aria-label={L.close}>
        <div />
        <div className="reveal">
          <SplitHeading text={L.close} />
          <Actions />
        </div>
      </section>
    </main>
  );
}
