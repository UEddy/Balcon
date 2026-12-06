import { useEffect, useRef, type ReactNode } from "react";
import { COPY } from "../copy";
import { HeroAnimation } from "./HeroAnimation";
import { startScrollMotion } from "./scrollMotion";

const L = COPY.landing;

function Chapter({ num, title, children }: { num: string; title: string; children: ReactNode }) {
  return (
    <section className="chapter" aria-label={title}>
      <div className="num reveal">{num}</div>
      <div className="reveal">
        <h2>{title}</h2>
        {children}
      </div>
    </section>
  );
}

function Actions() {
  return (
    <p className="actions">
      <a className="button" href="/app">
        {L.start}
      </a>
      <a className="button secondary" href="/heir">
        {L.heir}
      </a>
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
        <div className="hero-visual rise d2">
          <HeroAnimation />
        </div>
      </header>

      <div className="chapters">
        <div className="progress" aria-hidden="true">
          <div className="progress-fill" />
        </div>

        <Chapter num={L.before.num} title={L.before.title}>
          <p className="lede">{L.before.body}</p>
        </Chapter>

        <Chapter num={L.shift.num} title={L.shift.title}>
          <ol className="steps">
            {L.shift.steps.map((s, i) => (
              <li key={s.k}>
                <span className="k">
                  {String(i + 1).padStart(2, "0")} {s.k}
                </span>
                <strong>{s.title}</strong>
                {s.body}
              </li>
            ))}
          </ol>
        </Chapter>

        <Chapter num={L.after.num} title={L.after.title}>
          <p className="lede">{L.after.body}</p>
        </Chapter>

        <Chapter num={L.trust.num} title={L.trust.title}>
          <ul className="facts">
            {L.trust.facts.map((f) => (
              <li key={f.b}>
                <b>{f.b}</b>
                <span>{f.t}</span>
              </li>
            ))}
          </ul>
        </Chapter>

        <Chapter num={L.pricing.num} title={L.pricing.title}>
          <div className="price">
            <div>
              <b>{L.pricing.setup}</b>
              <span>{L.pricing.setupNote}</span>
            </div>
            <div>
              <b>{L.pricing.yearly}</b>
              <span>{L.pricing.yearlyNote}</span>
            </div>
          </div>
          <p>{L.pricing.body}</p>
        </Chapter>

        <Chapter num={L.pros.num} title={L.pros.title}>
          <p>{L.pros.body}</p>
        </Chapter>
      </div>

      <section className="chapter closing" aria-label={L.close}>
        <div />
        <div className="reveal">
          <h2>{L.close}</h2>
          <Actions />
        </div>
      </section>
    </main>
  );
}
