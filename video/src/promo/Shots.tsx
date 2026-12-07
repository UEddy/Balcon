import type { ReactNode } from "react";
import { AbsoluteFill, Easing, interpolate, useCurrentFrame } from "remotion";
import { MONO, SANS } from "../theme";
import { clamp, ease, Mark, T } from "./parts";
import { Browser, Phone, Screen, type Edit, type Snap } from "./Screen";
import { FPS } from "./timeline";

const smooth = Easing.bezier(0.45, 0, 0.2, 1);
/** Where the frame's centre sits on the stage (above the chapter bar). */
const C = { x: 960, y: 500 };

/** A camera key: at t seconds into the shot, zoom s onto the app point (x, y); no point means the screen's centre. */
export interface Cam {
  t: number;
  s?: number;
  x?: number;
  y?: number;
}
/** A scroll key: at t seconds, the page is scrolled to y. */
export interface Scroll {
  t: number;
  y: number;
}
/** A tap or click on the app point (x, y) at t seconds. */
export interface Tap {
  t: number;
  x: number;
  y: number;
}

const along = (keys: { t: number }[], f: number, pick: (k: never) => number) =>
  keys.length === 1 ? pick(keys[0] as never) : interpolate(f, keys.map((k) => k.t * FPS), keys.map((k) => pick(k as never)), { ...clamp, easing: smooth });

interface Layout {
  /** App pixels to stage pixels. */
  k: number;
  /** The screen's top-left corner on the stage. */
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The eased camera, the entrance and the pointer around one app screen. */
function Camera({ layout, cam, scrollY, taps, phone, children }: { layout: Layout; cam: Cam[]; scrollY: number; taps: Tap[]; phone: boolean; children: ReactNode }) {
  const f = useCurrentFrame();
  const toStage = (x: number, y: number) => ({ x: layout.left + x * layout.k, y: layout.top + (y - scrollY) * layout.k });
  const keys = cam.length ? cam : [{ t: 0 }];
  const zs = along(keys, f, (k: Cam) => k.s ?? 1);
  const px = along(keys, f, (k: Cam) => (k.x === undefined ? C.x : toStage(k.x, 0).x));
  const py = along(keys, f, (k: Cam) => (k.y === undefined ? C.y : layout.top + (k.y - scrollY) * layout.k));
  const enter = interpolate(f, [0, 7], [0, 1], { ...clamp, easing: ease });
  return (
    <AbsoluteFill style={{ opacity: enter }}>
      <div style={{ position: "absolute", inset: 0, transformOrigin: "0 0", transform: `translate(${C.x}px, ${C.y}px) scale(${zs * (0.985 + 0.015 * enter)}) translate(${-px}px, ${-py}px)` }}>
        {children}
        {taps.map((tap, i) => {
          const at = tap.t * FPS;
          const shown = f >= at - 14 && f < at + 16;
          if (!shown) return null;
          const p = toStage(tap.x, tap.y);
          const move = interpolate(f, [at - 14, at - 2], [1, 0], { ...clamp, easing: ease });
          const ring = interpolate(f, [at, at + 14], [0, 1], clamp);
          return (
            <div key={i} style={{ position: "absolute", left: p.x, top: p.y, pointerEvents: "none" }}>
              <div style={{ position: "absolute", left: -34, top: -34, width: 68, height: 68, borderRadius: 34, border: `3px solid ${T.brass}`, opacity: f >= at ? 1 - ring : 0, scale: `${0.4 + ring}` }} />
              {phone ? (
                <div style={{ position: "absolute", left: -22, top: -22, width: 44, height: 44, borderRadius: 22, background: "rgba(20,17,15,0.22)", opacity: 1 - ring, translate: `${move * 60}px ${move * 90}px` }} />
              ) : (
                <svg width={30} height={40} viewBox="0 0 24 32" style={{ position: "absolute", left: -3, top: -2, translate: `${move * 120}px ${move * 80}px`, filter: "drop-shadow(0 3px 4px rgba(0,0,0,0.25))" }}>
                  <path d="M2 2 L2 26 L8 20 L12 30 L16 28 L12 18 L20 18 Z" fill={T.ink} stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" />
                </svg>
              )}
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
}

/** A desktop screen of the app in a browser window. */
export function Desktop({ snap, url, scroll = [{ t: 0, y: 0 }], cam = [], taps = [], edit, k = 0.94 }: { snap: Snap; url: string; scroll?: Scroll[]; cam?: Cam[]; taps?: Tap[]; edit?: Edit; k?: number }) {
  const f = useCurrentFrame();
  // A page can scroll only so far: frame the camera on where it really is.
  const y = Math.min(along(scroll, f, (s: Scroll) => s.y), Math.max(0, snap.scrollHeight - snap.height));
  const w = snap.width * k;
  const h = snap.height * k + 44;
  const left = C.x - w / 2;
  const top = C.y - h / 2;
  const layout = { k, left, top: top + 44, width: w, height: h };
  return (
    <Camera layout={layout} cam={cam} scrollY={y} taps={taps} phone={false}>
      <div style={{ position: "absolute", left, top }}>
        <Browser url={url} width={w}>
          <div style={{ width: w, height: snap.height * k, overflow: "hidden" }}>
            <Screen snap={snap} scroll={Math.round(y)} edit={edit} style={{ transformOrigin: "0 0", scale: `${k}` }} />
          </div>
        </Browser>
      </div>
    </Camera>
  );
}

const PHONE_K = 0.86;
const BEZEL = 14;

/** A phone screen of the app. */
export function Mobile({ snap, scroll = [{ t: 0, y: 0 }], cam = [], taps = [], edit }: { snap: Snap; scroll?: Scroll[]; cam?: Cam[]; taps?: Tap[]; edit?: Edit }) {
  const f = useCurrentFrame();
  // A page can scroll only so far: frame the camera on where it really is.
  const y = Math.min(along(scroll, f, (s: Scroll) => s.y), Math.max(0, snap.scrollHeight - snap.height));
  const w = snap.width * PHONE_K;
  const h = snap.height * PHONE_K;
  const left = C.x - w / 2;
  const top = C.y - h / 2;
  return (
    <Camera layout={{ k: PHONE_K, left, top, width: w, height: h }} cam={cam} scrollY={y} taps={taps} phone>
      <div style={{ position: "absolute", left: left - BEZEL, top: top - BEZEL }}>
        <Phone>
          <div style={{ width: w, height: h, overflow: "hidden" }}>
            <Screen snap={snap} scroll={Math.round(y)} edit={edit} style={{ transformOrigin: "0 0", scale: `${PHONE_K}` }} />
          </div>
        </Phone>
      </div>
    </Camera>
  );
}

/** One message from the bot, appearing at t seconds, with its buttons. */
export interface ChatMessage {
  t: number;
  time: string;
  text: string;
  buttons: string[];
}

/**
 * A chat with Balcon's bot, @trybalconbot, on a phone: a plain, neutral chat
 * layout of our own in the site's colours. The words are the bot's own
 * (services/backend/src/telegram.ts).
 */
export function BotChat({ messages, who }: { messages: ChatMessage[]; who: string }) {
  const f = useCurrentFrame();
  const w = 412 * PHONE_K;
  const h = 915 * PHONE_K;
  const enter = interpolate(f, [0, 7], [0, 1], { ...clamp, easing: ease });
  return (
    <AbsoluteFill style={{ opacity: enter, scale: `${1.12 * (0.985 + 0.015 * enter)}` }}>
      <div style={{ position: "absolute", left: C.x - w / 2 - BEZEL, top: C.y - h / 2 - BEZEL }}>
        <Phone>
          <div style={{ width: w, height: h, background: T.paper2, fontFamily: SANS, color: T.ink, display: "flex", flexDirection: "column" }}>
            <div style={{ height: 92, background: "#fff", borderBottom: `1px solid ${T.line}`, display: "flex", alignItems: "center", gap: 14, padding: "26px 20px 0" }}>
              <div style={{ width: 46, height: 46, borderRadius: 23, background: T.paper2, border: `1px solid ${T.line}`, display: "grid", placeItems: "center" }}>
                <Mark p={1} size={30} stroke={5} />
              </div>
              <div>
                <div style={{ fontWeight: 600, fontSize: 18 }}>@trybalconbot</div>
                <div style={{ fontSize: 14, color: T.muted }}>bot</div>
              </div>
            </div>
            <div style={{ fontFamily: MONO, fontSize: 12, letterSpacing: "0.1em", textTransform: "uppercase", color: T.muted, textAlign: "center", padding: "18px 0 6px" }}>{who}</div>
            <div style={{ padding: "8px 16px", display: "flex", flexDirection: "column", gap: 14 }}>
              {messages.map((m, i) => {
                const at = m.t * FPS;
                const p = interpolate(f, [at, at + 10], [0, 1], { ...clamp, easing: ease });
                return (
                  <div key={i} style={{ opacity: p, translate: `0 ${(1 - p) * 26}px`, maxWidth: "88%" }}>
                    <div style={{ background: "#fff", borderRadius: "18px 18px 18px 6px", padding: "14px 16px 10px", fontSize: 18, lineHeight: 1.4, boxShadow: "0 1px 2px rgba(20,17,15,0.08)" }}>
                      {m.text}
                      <div style={{ textAlign: "right", fontSize: 12, color: T.muted, marginTop: 4 }}>{m.time}</div>
                    </div>
                    <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                      {m.buttons.map((b) => (
                        <div key={b} style={{ flex: 1, textAlign: "center", padding: "11px 0", borderRadius: 12, background: "rgba(255,255,255,0.75)", border: `1px solid ${T.line}`, fontSize: 16, fontWeight: 500 }}>
                          {b}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </Phone>
      </div>
    </AbsoluteFill>
  );
}

/** A clock in the site's mono type, running from one time to another between two moments: time passing, shown as time. */
export function Clock({ from, to, start, end, label, size = 120, style }: { from: string; to: string; start: number; end: number; label?: string; size?: number; style?: React.CSSProperties }) {
  const f = useCurrentFrame();
  const sec = (t: string) => t.split(":").reduce((n, x) => n * 60 + Number(x), 0);
  const now = Math.round(interpolate(f, [start * FPS, end * FPS], [sec(from), sec(to)], { ...clamp, easing: Easing.inOut(Easing.quad) }));
  const hh = String(Math.floor(now / 3600)).padStart(2, "0");
  const mm = String(Math.floor((now % 3600) / 60)).padStart(2, "0");
  const ss = String(now % 60).padStart(2, "0");
  return (
    <div style={{ fontFamily: MONO, color: T.ink, ...style }}>
      {label && <div style={{ fontSize: 22, letterSpacing: "0.14em", textTransform: "uppercase", color: T.brassDeep, marginBottom: 10 }}>{label}</div>}
      <div style={{ fontSize: size, fontWeight: 500, letterSpacing: "-0.02em", fontVariantNumeric: "tabular-nums" }}>
        {hh}:{mm}:{ss}
        <span style={{ fontSize: size / 3, color: T.muted, marginLeft: 16 }}>UTC</span>
      </div>
    </div>
  );
}
