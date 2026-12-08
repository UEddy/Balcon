import type { ReactNode } from "react";
import { Img, interpolate, staticFile, useCurrentFrame } from "remotion";
import { MONO, SANS, SERIF } from "../theme";
import { clamp, ease, Kicker, T } from "./parts";
import { FPS } from "./timeline";

/**
 * A real screenshot of Concordium Wallet for Web (video/public/rec/), in a
 * window frame. The pointer presses the button at (tapX, tapY), in pixels of
 * the screenshot, at `tapAt` seconds; then `after` shows under the window.
 */
export function RealWallet({ src, srcW, srcH, width, tapX, tapY, tapAt, after }: { src: string; srcW: number; srcH: number; width: number; tapX: number; tapY: number; tapAt: number; after?: [string, string] }) {
  const f = useCurrentFrame();
  const k = width / srcW;
  const enter = interpolate(f, [0, 8], [0, 1], { ...clamp, easing: ease });
  const at = tapAt * FPS;
  const move = interpolate(f, [at - 16, at - 2], [1, 0], { ...clamp, easing: ease });
  const ring = interpolate(f, [at, at + 14], [0, 1], clamp);
  const ok = interpolate(f, [at + 10, at + 22], [0, 1], { ...clamp, easing: ease });
  return (
    <div style={{ opacity: enter, translate: `0 ${(1 - enter) * 30}px` }}>
      <Kicker style={{ fontSize: 17, marginBottom: 12 }}>Concordium Wallet for Web</Kicker>
      <div style={{ position: "relative", width, height: srcH * k, borderRadius: 18, overflow: "hidden", boxShadow: "0 30px 80px rgba(20,17,15,0.22)", border: "1px solid rgba(20,17,15,0.2)" }}>
        <Img src={staticFile(src)} style={{ width, height: srcH * k, display: "block" }} />
        <div style={{ position: "absolute", left: tapX * k, top: tapY * k, pointerEvents: "none" }}>
          <div style={{ position: "absolute", left: -34, top: -34, width: 68, height: 68, borderRadius: 34, border: `3px solid ${T.brass}`, opacity: f >= at && f < at + 16 ? 1 - ring : 0, scale: `${0.4 + ring}` }} />
          {f < at + 16 && (
            <svg width={30} height={40} viewBox="0 0 24 32" style={{ position: "absolute", left: -3, top: -2, opacity: 1 - ring, translate: `${move * 160}px ${move * 110}px`, filter: "drop-shadow(0 3px 4px rgba(0,0,0,0.25))" }}>
              <path d="M2 2 L2 26 L8 20 L12 30 L16 28 L12 18 L20 18 Z" fill={T.ink} stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" />
            </svg>
          )}
        </div>
      </div>
      {after && (
        <div style={{ marginTop: 18, opacity: ok, display: "flex", alignItems: "center", gap: 12, fontFamily: MONO, fontSize: 15, color: T.brassDeep }}>
          <TickSmall /> <span style={{ fontFamily: SANS, fontSize: 20, color: T.ink }}>{after[0]}</span> {after[1]}
        </div>
      )}
    </div>
  );
}

function TickSmall() {
  return (
    <svg width={30} height={30} viewBox="0 0 24 24">
      <circle cx="12" cy="12" r="11" fill={T.brass} />
      <path d="m7 12.4 3.2 3.2L17 8.8" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** A caption that rises in at `at` seconds into the shot: a mono label and a serif line. */
export function Caption({ at = 0, label, children, style }: { at?: number; label: string; children: ReactNode; style?: React.CSSProperties }) {
  const f = useCurrentFrame();
  const p = interpolate(f, [at * FPS, at * FPS + 10], [0, 1], { ...clamp, easing: ease });
  return (
    <div style={{ position: "absolute", opacity: p, translate: `0 ${(1 - p) * 24}px`, ...style }}>
      <Kicker>{label}</Kicker>
      <div style={{ fontFamily: SERIF, fontSize: 64, lineHeight: 1.05, marginTop: 12, color: T.ink, maxWidth: 640 }}>{children}</div>
    </div>
  );
}
