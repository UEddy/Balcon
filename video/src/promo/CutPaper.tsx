import { interpolate, useCurrentFrame } from "remotion";
import { clamp, ease, T } from "./parts";

/**
 * Cut-paper pieces: a key, a drawer, a phone, gold and a locked wallet. Flat
 * shapes with a paper shadow, drawn here for Balcon in the site's colours.
 */
const shadow = "drop-shadow(0 18px 22px rgba(20,17,15,0.18)) drop-shadow(0 2px 2px rgba(20,17,15,0.12))";

export function Key() {
  return (
    <svg viewBox="0 0 240 120" width={360}>
      <circle cx="58" cy="60" r="44" fill={T.brass} />
      <circle cx="58" cy="60" r="17" fill={T.paper} />
      <path d="M96 50 H226 V70 H206 V90 H186 V70 H166 V84 H148 V70 H96 Z" fill={T.brass} />
    </svg>
  );
}
export function Drawer() {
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
export function PhoneShape() {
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
export function Gold() {
  return (
    <svg viewBox="0 0 260 150" width={360}>
      <path d="M30 140 L60 76 H200 L230 140 Z" fill={T.brassDeep} />
      <path d="M76 76 L100 20 H160 L184 76 Z" fill={T.brass} />
      <path d="M100 20 H160 L150 40 H110 Z" fill="#d4b47e" />
    </svg>
  );
}

/** A wallet held shut: ink body, brass lock. */
export function Locked() {
  return (
    <svg viewBox="0 0 260 220" width={340}>
      <rect x="10" y="40" width="240" height="160" rx="22" fill={T.ink} />
      <rect x="150" y="92" width="110" height="56" rx="14" fill={T.paper2} />
      <path d="M88 96 V70 a32 32 0 0 1 64 0 V96" fill="none" stroke={T.brass} strokeWidth="14" strokeLinecap="round" />
      <rect x="70" y="92" width="100" height="78" rx="12" fill={T.brass} />
      <circle cx="120" cy="124" r="9" fill={T.ink} />
      <rect x="116" y="128" width="8" height="22" rx="4" fill={T.ink} />
    </svg>
  );
}

/** One cut-paper piece dropping in with its paper shadow. */
export function Piece({ children, at = 0, from = [0, 80] as [number, number], rot = 0 }: { children: React.ReactNode; at?: number; from?: [number, number]; rot?: number }) {
  const f = useCurrentFrame();
  const p = interpolate(f, [at, at + 14], [0, 1], { ...clamp, easing: ease });
  return (
    <div style={{ filter: shadow, opacity: p, translate: `${(1 - p) * from[0]}px ${(1 - p) * from[1]}px`, rotate: `${rot * (0.3 + 0.7 * p)}deg` }}>{children}</div>
  );
}
