import { COPY } from "../copy";

const A = COPY.landing.anim;
const TICKS = [0, 1, 2, 3, 4];
const MISSED = [5, 6, 7];

/**
 * The product in one quiet loop: check-ins tick by, they stop, the waiting
 * period fills in brass, a verified mark appears, and one valuable moves
 * across to the heir. Transform and opacity only. The static drawing is the
 * final frame, which is all that shows under prefers-reduced-motion.
 */
export function HeroAnimation() {
  return (
    <svg className="hero-anim" viewBox="0 0 520 236" role="img" aria-label={A.label}>
      <g className="ha-all">
        <text className="ha-label" x="0" y="14">
          {A.checkins}
        </text>
        {TICKS.map((i) => (
          <line key={i} className={`ha-tick ha-t${i}`} x1={6 + i * 26} y1="30" x2={6 + i * 26} y2="58" />
        ))}
        {MISSED.map((i) => (
          <circle key={i} className="ha-missed" cx={6 + i * 26} cy="44" r="2.2" />
        ))}

        <text className="ha-label" x="0" y="96">
          {A.waiting}
        </text>
        <rect className="ha-track" x="0" y="108" width="400" height="6" rx="3" />
        <rect className="ha-fill" x="0" y="108" width="400" height="6" rx="3" />

        <g className="ha-verified">
          <circle cx="470" cy="111" r="17" />
          <path d="M462 111.5l5.5 5.5 10-11" />
        </g>
        <text className="ha-label ha-verified-label" x="470" y="148" textAnchor="middle">
          {A.verified}
        </text>

        <line className="ha-rail" x1="0" y1="206" x2="520" y2="206" />
        <text className="ha-label" x="0" y="232">
          {A.from}
        </text>
        <text className="ha-label" x="520" y="232" textAnchor="end">
          {A.to}
        </text>
        <rect className="ha-valuable" x="490" y="186" width="20" height="20" rx="4" />
      </g>
    </svg>
  );
}
