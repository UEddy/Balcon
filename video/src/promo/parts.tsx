import type { CSSProperties, ReactNode } from "react";
import { AbsoluteFill, Easing, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { MONO, SANS, SERIF, THEMES } from "../theme";
import { CHAPTERS, FPS, TOTAL } from "./timeline";

export const T = THEMES.light;
export const ease = Easing.bezier(0.16, 1, 0.3, 1);
export const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/** Cream, with the faint warmth of the site's hero glow. */
export function Stage({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return (
    <AbsoluteFill style={{ background: `radial-gradient(120% 90% at 70% 20%, #f7f7f5, ${T.paper} 60%)`, color: T.ink, fontFamily: SANS, ...style }}>
      {children}
    </AbsoluteFill>
  );
}

/** Kinetic type, word by word: every `gap` frames from `start`, or at `times` (seconds into the shot, one per word) to follow the voice. */
export function Kinetic({ text, start = 0, gap = 4, size = 132, italicFrom, times }: { text: string; start?: number; gap?: number; size?: number; italicFrom?: number; times?: number[] }) {
  const f = useCurrentFrame();
  const words = text.split(" ");
  return (
    <h1 style={{ margin: 0, fontFamily: SERIF, fontWeight: 400, fontSize: size, lineHeight: 1.02, letterSpacing: "-0.015em", maxWidth: 1500 }}>
      {words.map((w, i) => {
        const at = times ? Math.round(times[i] * FPS) - 3 : start + i * gap;
        return (
          <span key={i} style={{ display: "inline-block", overflow: "hidden", verticalAlign: "top", paddingBottom: "0.12em", marginRight: "0.24em" }}>
            <span
              style={{
                display: "inline-block",
                fontStyle: italicFrom !== undefined && i >= italicFrom ? "italic" : "normal",
                color: italicFrom !== undefined && i >= italicFrom ? T.brassDeep : T.ink,
                translate: `0 ${interpolate(f, [at, at + 18], [110, 0], { ...clamp, easing: ease })}%`,
                opacity: interpolate(f, [at, at + 10], [0, 1], clamp),
              }}
            >
              {w}
            </span>
          </span>
        );
      })}
    </h1>
  );
}

/** A small label in the site's mono caps. */
export function Kicker({ children, color = T.brassDeep, style }: { children: ReactNode; color?: string; style?: CSSProperties }) {
  return <div style={{ fontFamily: MONO, fontSize: 22, letterSpacing: "0.16em", textTransform: "uppercase", color, ...style }}>{children}</div>;
}

/** The loop mark, drawn by p from 0 to 1. */
export function Mark({ p, size = 220, stroke = 4.4 }: { p: number; size?: number; stroke?: number }) {
  const lead = interpolate(p, [0, 0.75], [1, 0], clamp);
  const tail = interpolate(p, [0.6, 1], [1, 0], clamp);
  return (
    <svg viewBox="3.5 13.5 57 33" width={size} height={(size * 33) / 57} style={{ overflow: "visible" }}>
      <path d="M6 44 H12 C22 44 30 38 30 28 C30 20 24 16 19 16 C13 16 9 21 9 27 C9 37 18 44 28 44" pathLength={1} strokeDasharray="1 2" strokeDashoffset={lead} fill="none" stroke={T.ink} strokeWidth={stroke} strokeLinecap="round" />
      <path d="M28 44 H58" pathLength={1} strokeDasharray="1 2" strokeDashoffset={tail} fill="none" stroke={T.brass} strokeWidth={stroke} strokeLinecap="round" />
    </svg>
  );
}

/** The segmented chapter bar along the bottom, filling in brass as the video plays. */
export function ChapterBar() {
  const f = useCurrentFrame();
  const { width } = useVideoConfig();
  const t = f / FPS;
  const margin = 96;
  const gapPx = 10;
  const usable = width - margin * 2 - gapPx * (CHAPTERS.length - 1);
  return (
    <div style={{ position: "absolute", left: margin, right: margin, bottom: 44, display: "flex", gap: gapPx }}>
      {CHAPTERS.map((c) => {
        const p = interpolate(t, [c.from, c.to], [0, 1], clamp);
        const current = t >= c.from && t < c.to;
        return (
          <div key={c.key} style={{ width: (usable * (c.to - c.from)) / TOTAL }}>
            <div style={{ fontFamily: MONO, fontSize: 17, letterSpacing: "0.14em", textTransform: "uppercase", color: current ? T.ink : T.muted, marginBottom: 10, whiteSpace: "nowrap" }}>{c.label}</div>
            <div style={{ height: 5, borderRadius: 5, background: T.line, overflow: "hidden" }}>
              <div style={{ height: "100%", width: "100%", background: T.brass, transformOrigin: "left", scale: `${p} 1` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
