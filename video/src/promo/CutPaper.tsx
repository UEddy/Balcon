import { interpolate, useCurrentFrame } from "remotion";
import { clamp, ease, T } from "./parts";

/**
 * Four cut-paper pieces: a key, a drawer, a phone and gold. Flat shapes with
 * a paper shadow, drawn here for Balcon in the site's colours.
 */
const shadow = "drop-shadow(0 18px 22px rgba(20,17,15,0.18)) drop-shadow(0 2px 2px rgba(20,17,15,0.12))";

function Key() {
  return (
    <svg viewBox="0 0 240 120" width={360}>
      <circle cx="58" cy="60" r="44" fill={T.brass} />
      <circle cx="58" cy="60" r="17" fill={T.paper} />
      <path d="M96 50 H226 V70 H206 V90 H186 V70 H166 V84 H148 V70 H96 Z" fill={T.brass} />
    </svg>
  );
}
function Drawer() {
  return (
    <svg viewBox="0 0 260 200" width={380}>
      <rect x="10" y="20" width="240" height="170" rx="10" fill={T.ink} />
      <rect x="28" y="40" width="204" height="62" rx="6" fill={T.paper2} />
      <rect x="28" y="112" width="204" height="62" rx="6" fill={T.paper2} />
      <rect x="104" y="64" width="52" height="12" rx="6" fill={T.brass} />
      <rect x="104" y="136" width="52" height="12" rx="6" fill={T.brass} />
    </svg>
  );
}
function PhoneShape() {
  return (
    <svg viewBox="0 0 140 260" width={200}>
      <rect x="6" y="6" width="128" height="248" rx="22" fill={T.ink} />
      <rect x="18" y="28" width="104" height="196" rx="8" fill={T.card} />
      <rect x="32" y="52" width="76" height="10" rx="5" fill={T.brass} />
      <rect x="32" y="74" width="56" height="8" rx="4" fill={T.lineStrong} />
      <rect x="32" y="92" width="64" height="8" rx="4" fill={T.lineStrong} />
    </svg>
  );
}
function Gold() {
  return (
    <svg viewBox="0 0 260 150" width={360}>
      <path d="M30 140 L60 76 H200 L230 140 Z" fill={T.brassDeep} />
      <path d="M76 76 L100 20 H160 L184 76 Z" fill={T.brass} />
      <path d="M100 20 H160 L150 40 H110 Z" fill="#d4b47e" />
    </svg>
  );
}

const PIECES = [
  { el: <Key />, x: 330, y: 250, from: [-500, -80], rot: -12, at: 0 },
  { el: <Drawer />, x: 1290, y: 210, from: [520, -120], rot: 6, at: 8 },
  { el: <PhoneShape />, x: 470, y: 600, from: [-420, 320], rot: 9, at: 16 },
  { el: <Gold />, x: 1250, y: 640, from: [480, 300], rot: -5, at: 24 },
];

/** The pieces float in, drift slowly, then fade (about 9 s). */
export function CutPaper({ fadeAt }: { fadeAt: number }) {
  const f = useCurrentFrame();
  return (
    <>
      {PIECES.map((p, i) => {
        const inP = interpolate(f, [p.at, p.at + 40], [0, 1], { ...clamp, easing: ease });
        const drift = Math.sin((f + i * 23) / 40) * 10;
        const out = interpolate(f, [fadeAt + i * 4, fadeAt + i * 4 + 24], [1, 0], clamp);
        return (
          <div
            key={i}
            style={{
              position: "absolute",
              left: p.x,
              top: p.y,
              filter: shadow,
              opacity: inP * out,
              translate: `${(1 - inP) * p.from[0]}px ${(1 - inP) * p.from[1] + drift - (1 - out) * 40}px`,
              rotate: `${p.rot * (0.4 + 0.6 * inP)}deg`,
            }}
          >
            {p.el}
          </div>
        );
      })}
    </>
  );
}
