import type { CSSProperties, ReactNode } from "react";
import { AbsoluteFill } from "remotion";
import { MONO, SANS, SERIF, type Theme } from "./theme";

/** CSS pixels of the phone screen; the screen is drawn at this size and scaled to fit the frame. */
export const SCREEN_W = 390;
export const SCREEN_H = 780;

/** A plain phone of Balcon's own drawing, an ink body with the screen inside, rising from the bottom edge of the frame. */
export function Phone({ t, children, bare }: { t: Theme; children: ReactNode; bare?: boolean }) {
  if (bare) {
    // The screen alone, filling the frame: for the site's hero windows, which frame it themselves.
    return (
      <AbsoluteFill style={{ background: t.card }}>
        <div
          style={{
            width: SCREEN_W,
            height: SCREEN_H,
            scale: "1.85",
            transformOrigin: "0 0",
            position: "absolute",
            top: 60,
            left: 0,
            fontFamily: SANS,
            color: t.ink,
            fontSize: 16,
            lineHeight: 1.5,
          }}
        >
          {children}
        </div>
      </AbsoluteFill>
    );
  }
  const scale = 1.3;
  return (
    <AbsoluteFill style={{ background: t.paper, alignItems: "center", justifyContent: "flex-start", paddingTop: 72 }}>
      <div
        style={{
          width: SCREEN_W * scale + 28,
          height: SCREEN_H * scale + 28,
          borderRadius: 72,
          background: t.device,
          padding: 14,
          boxShadow: "0 40px 80px -30px rgba(20, 17, 15, 0.45), 0 12px 24px -12px rgba(20, 17, 15, 0.3)",
        }}
      >
        <div style={{ width: SCREEN_W * scale, height: SCREEN_H * scale, borderRadius: 58, overflow: "hidden", background: t.paper, position: "relative" }}>
          <div
            style={{
              width: SCREEN_W,
              height: SCREEN_H,
              scale: String(scale),
              transformOrigin: "0 0",
              position: "absolute",
              top: 0,
              left: 0,
              fontFamily: SANS,
              color: t.ink,
              fontSize: 16,
              lineHeight: 1.5,
            }}
          >
            {children}
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
}

/** The site header as it shows on a phone: the mark, the wordmark and the testnet pill. */
export function TopBar({ t }: { t: Theme }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "52px 22px 16px", borderBottom: `1px solid ${t.line}` }}>
      <svg viewBox="3.5 13.5 57 33" style={{ width: 34, height: 20, overflow: "visible" }} aria-hidden="true">
        <path d="M6 44 H12 C22 44 30 38 30 28 C30 20 24 16 19 16 C13 16 9 21 9 27 C9 37 18 44 28 44" fill="none" stroke={t.ink} strokeWidth={5} strokeLinecap="round" />
        <path d="M28 44 H58" fill="none" stroke={t.brass} strokeWidth={5} strokeLinecap="round" />
      </svg>
      <span style={{ fontFamily: SERIF, fontSize: 26, lineHeight: 1 }}>Balcon</span>
      <span
        style={{
          marginLeft: 6,
          fontFamily: MONO,
          fontSize: 10,
          letterSpacing: "0.1em",
          textTransform: "uppercase",
          color: t.muted,
          border: `1px solid ${t.lineStrong}`,
          borderRadius: 99,
          padding: "2px 8px",
        }}
      >
        Testnet
      </span>
    </div>
  );
}

export function Button({ t, children, style }: { t: Theme; children: ReactNode; style?: CSSProperties }) {
  return (
    <div
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        minHeight: 44,
        padding: "10px 18px",
        borderRadius: 10,
        border: `1px solid ${t.ink}`,
        background: t.ink,
        color: t.onInk,
        fontSize: 15,
        fontWeight: 500,
        ...style,
      }}
    >
      {children}
    </div>
  );
}

/** A brass disc with a check that draws itself as p goes from 0 to 1. */
export function Check({ t, p, size = 28 }: { t: Theme; p: number; size?: number }) {
  return (
    <svg viewBox="0 0 28 28" style={{ width: size, height: size, flex: "none" }} aria-hidden="true">
      <circle cx={14} cy={14} r={14 * Math.min(1, p * 2)} fill={t.brass} />
      <path
        d="M8.5 14.5 L12.5 18.5 L20 10"
        fill="none"
        stroke={t.paper}
        strokeWidth={2.6}
        strokeLinecap="round"
        strokeLinejoin="round"
        pathLength={1}
        strokeDasharray={1}
        strokeDashoffset={1 - Math.max(0, Math.min(1, p * 2 - 1))}
      />
    </svg>
  );
}

/** The tap: a brass ring that lands on a point and fades. */
export function Tap({ t, x, y, p }: { t: Theme; x: number; y: number; p: number }) {
  if (p <= 0 || p >= 1) return null;
  const r = 30 - 12 * Math.min(1, p * 2.2);
  const o = p < 0.45 ? p / 0.45 : 1 - (p - 0.45) / 0.55;
  return (
    <div
      style={{
        position: "absolute",
        left: x - r,
        top: y - r,
        width: r * 2,
        height: r * 2,
        borderRadius: "50%",
        border: `2px solid ${t.brass}`,
        background: `color-mix(in srgb, ${t.brass} 22%, transparent)`,
        opacity: o,
      }}
    />
  );
}
