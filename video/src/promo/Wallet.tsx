import type { ReactNode } from "react";
import { interpolate, useCurrentFrame } from "remotion";
import { MONO, SANS, SERIF } from "../theme";
import { clamp, ease, Kicker, T } from "./parts";
import { FPS } from "./timeline";

/**
 * The owner's wallet approval, drawn in Balcon's own style: what the wallet
 * asks the owner to approve, the pointer pressing Approve at `approveAt`
 * (seconds into the shot), then the approved state.
 */
export function WalletApproval({ title, rows, approveAt, done, after, width = 640 }: { title: string; rows: [string, string][]; approveAt: number; done: string; after?: [string, string]; width?: number }) {
  const f = useCurrentFrame();
  const enter = interpolate(f, [0, 8], [0, 1], { ...clamp, easing: ease });
  const at = approveAt * FPS;
  const move = interpolate(f, [at - 16, at - 2], [1, 0], { ...clamp, easing: ease });
  const ring = interpolate(f, [at, at + 14], [0, 1], clamp);
  const ok = interpolate(f, [at + 6, at + 16], [0, 1], { ...clamp, easing: ease });
  return (
    <div style={{ width, opacity: enter, translate: `0 ${(1 - enter) * 30}px`, background: "#fff", borderRadius: 22, border: `1px solid ${T.line}`, boxShadow: "0 30px 80px rgba(20,17,15,0.16), 0 2px 6px rgba(20,17,15,0.06)", fontFamily: SANS, color: T.ink, overflow: "hidden" }}>
      <div style={{ padding: "26px 32px 20px", borderBottom: `1px solid ${T.line}` }}>
        <Kicker style={{ fontSize: 17 }}>Concordium Wallet for Web</Kicker>
        <div style={{ fontFamily: SERIF, fontSize: 46, lineHeight: 1.05, marginTop: 10 }}>{title}</div>
      </div>
      <div style={{ padding: "10px 32px 6px" }}>
        {rows.map(([k, v]) => (
          <div key={k} style={{ display: "flex", justifyContent: "space-between", gap: 24, padding: "13px 0", borderBottom: `1px solid ${T.line}`, fontSize: 24 }}>
            <span style={{ color: T.muted }}>{k}</span>
            <span style={{ fontFamily: MONO, fontSize: 22, textAlign: "right" }}>{v}</span>
          </div>
        ))}
        {after && (
          <div style={{ display: "flex", justifyContent: "space-between", gap: 24, padding: "13px 0", borderBottom: `1px solid ${T.line}`, fontSize: 24, opacity: interpolate(f, [at + 14, at + 26], [0, 1], clamp) }}>
            <span style={{ color: T.muted }}>{after[0]}</span>
            <span style={{ fontFamily: MONO, fontSize: 16, color: T.brassDeep, textAlign: "right", wordBreak: "break-all" }}>{after[1]}</span>
          </div>
        )}
      </div>
      <div style={{ position: "relative", display: "flex", gap: 14, padding: "20px 32px 28px" }}>
        <div style={{ flex: 1, textAlign: "center", padding: "16px 0", borderRadius: 999, border: `1px solid ${T.lineStrong}`, fontSize: 24, opacity: 1 - ok }}>Reject</div>
        <div style={{ position: "relative", flex: 1, textAlign: "center", padding: "16px 0", borderRadius: 999, background: T.ink, color: T.onInk, fontSize: 24, fontWeight: 500 }}>
          Approve
          <div style={{ position: "absolute", left: "50%", top: "50%", pointerEvents: "none" }}>
            <div style={{ position: "absolute", left: -34, top: -34, width: 68, height: 68, borderRadius: 34, border: `3px solid ${T.brass}`, opacity: f >= at && f < at + 16 ? 1 - ring : 0, scale: `${0.4 + ring}` }} />
            {f < at + 16 && (
              <svg width={30} height={40} viewBox="0 0 24 32" style={{ position: "absolute", left: -3, top: -2, opacity: 1 - ring, translate: `${move * 160}px ${move * 110}px`, filter: "drop-shadow(0 3px 4px rgba(0,0,0,0.25))" }}>
                <path d="M2 2 L2 26 L8 20 L12 30 L16 28 L12 18 L20 18 Z" fill={T.ink} stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" />
              </svg>
            )}
          </div>
        </div>
        <div style={{ position: "absolute", inset: "20px 32px 28px", display: "flex", alignItems: "center", justifyContent: "center", gap: 14, borderRadius: 999, background: T.paper2, fontSize: 26, color: T.brassDeep, opacity: ok }}>
          <TickSmall /> {done}
        </div>
      </div>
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
