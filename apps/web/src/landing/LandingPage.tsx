import { COPY } from "../copy";
import { Mark } from "../ui/Mark";

const L = COPY.landing;

function Chapter({ num, title, children }: { num: string; title: string; children: React.ReactNode }) {
  return (
    <section className="chapter" aria-label={title}>
      <div className="num">{num}</div>
      <div>
        <h2>{title}</h2>
        {children}
      </div>
    </section>
  );
}

/** The story in three acts, then trust, price and the professional path. */
export function LandingPage() {
  return (
    <main className="landing">
      <header className="hero">
        <div>
          <p className="eyebrow rise">{L.eyebrow}</p>
          <h1 className="rise d1">
            {L.title} <em>{L.titleEm}</em>
          </h1>
          <p className="lede rise d2">{L.lede}</p>
          <p className="actions rise d3">
            <a className="button" href="/app">
              {L.start}
            </a>
            <a className="button secondary" href="/heir">
              {L.heir}
            </a>
          </p>
        </div>
        <div className="hero-mark rise d2" role="img" aria-label={L.markAlt}>
          <Mark size={240} />
        </div>
      </header>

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

      <section className="chapter" aria-label={L.close}>
        <div />
        <div>
          <h2>{L.close}</h2>
          <p>
            <a className="button" href="/app">
              {L.start}
            </a>
            <a className="button secondary" href="/heir">
              {L.heir}
            </a>
          </p>
        </div>
      </section>
    </main>
  );
}
