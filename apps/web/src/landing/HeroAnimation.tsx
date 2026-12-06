import { COPY } from "../copy";

const A = COPY.landing.anim;
const TICKS = [0, 1, 2, 3, 4];
const MISSED = [5, 6, 7];

/**
 * The product in one quiet loop: check-ins tick by, they stop, the waiting
 * period fills in brass, a verified mark appears, and one valuable moves
 * across to the heir. Transform and opacity only. The static drawing is the
 * final frame, which is all that shows under prefers-reduced-motion.
 *
 * Labels are HTML, not SVG text, so they keep a readable size however far
 * the drawing scales down.
 */
export function HeroAnimation() {
  return (
    <div className="hero-anim ha-all" role="img" aria-label={A.label}>
      <span className="ha-label" aria-hidden="true">
        {A.checkins}
      </span>
      <svg className="ha-row" viewBox="0 0 520 32" aria-hidden="true">
        {TICKS.map((i) => (
          <line key={i} className={`ha-tick ha-t${i}`} x1={6 + i * 26} y1="3" x2={6 + i * 26} y2="29" />
        ))}
        {MISSED.map((i) => (
          <circle key={i} className="ha-missed" cx={6 + i * 26} cy="16" r="2.2" />
        ))}
      </svg>

      <span className="ha-label" aria-hidden="true">
        {A.waiting}
      </span>
      <svg className="ha-row" viewBox="0 0 520 40" aria-hidden="true">
        <rect className="ha-track" x="0" y="17" width="420" height="6" rx="3" />
        <rect className="ha-fill" x="0" y="17" width="420" height="6" rx="3" />
        <g className="ha-verified">
          <circle cx="494" cy="20" r="17" />
          <path d="M486 20.5l5.5 5.5 10-11" />
        </g>
      </svg>
      <span className="ha-label ha-verified-label" aria-hidden="true">
        {A.verified}
      </span>

      <svg className="ha-row ha-rail-row" viewBox="0 0 520 28" aria-hidden="true">
        <line className="ha-rail" x1="0" y1="22" x2="520" y2="22" />
        <rect className="ha-valuable" x="490" y="2" width="20" height="20" rx="4" />
      </svg>
      <span className="ha-ends" aria-hidden="true">
        <span className="ha-label">{A.from}</span>
        <span className="ha-label">{A.to}</span>
      </span>
    </div>
  );
}
