import { Easing, OffthreadVideo, interpolate, staticFile, useCurrentFrame } from "remotion";
import { MONO, SERIF } from "../theme";
import { DRAW_CURSOR_ON_CLIPS, MEDIA } from "./media";
import { clamp, ease, Kicker, Stage, T } from "./parts";
import { FPS, type Key, type Recording as Rec } from "./timeline";

const smooth = Easing.inOut(Easing.cubic);

/** Eases a value through the keys (seconds to frames). */
function along(keys: Key[], f: number, pick: (k: Key) => number): number {
  if (keys.length === 0) return 0;
  if (keys.length === 1) return pick(keys[0]!);
  return interpolate(
    f,
    keys.map((k) => k.t * FPS),
    keys.map(pick),
    { ...clamp, easing: smooth },
  );
}

const DESKTOP = { w: 1400, h: 788, top: 158 };
const PHONE = { w: 372, h: 800, top: 150 };

/**
 * One screen recording in its frame: a browser window for the desktop, a
 * phone for the phone. The camera zooms onto the moment that matters; clicks
 * ring in brass. Until the clip exists, a placeholder says what to record.
 */
export function Recording({ rec, kicker }: { rec: Rec; kicker: string }) {
  const f = useCurrentFrame();
  const file = MEDIA.recordings[rec.id];
  const phone = rec.device === "phone";
  const box = phone ? PHONE : DESKTOP;
  const left = (1920 - box.w) / 2;

  const zs = along(rec.zoom, f, (k) => k.s ?? 1);
  const zx = along(rec.zoom, f, (k) => k.x);
  const zy = along(rec.zoom, f, (k) => k.y);
  const px = along(rec.pointer, f, (k) => k.x);
  const py = along(rec.pointer, f, (k) => k.y);
  const clicks = rec.pointer.filter((k) => k.click);
  const showPointer = rec.pointer.length > 0 && (!file || DRAW_CURSOR_ON_CLIPS);

  const enter = interpolate(f, [0, 16], [0, 1], { ...clamp, easing: ease });
  const leave = interpolate(f, [rec.dur * FPS - 12, rec.dur * FPS], [1, 0], clamp);

  return (
    <Stage>
      {/* Caption: where we are in the story. */}
      <div style={{ position: "absolute", left: 96, top: 52, opacity: enter * leave }}>
        <Kicker>{kicker}</Kicker>
        <div style={{ fontFamily: SERIF, fontSize: 54, lineHeight: 1.1, marginTop: 6 }}>{rec.title}</div>
      </div>

      <div
        style={{
          position: "absolute",
          left,
          top: box.top,
          width: box.w,
          height: box.h,
          borderRadius: phone ? 54 : 18,
          overflow: "hidden",
          background: T.card,
          boxShadow: "0 2px 4px rgba(20,17,15,0.06), 0 40px 80px -30px rgba(20,17,15,0.35)",
          outline: phone ? `12px solid ${T.ink}` : `1px solid ${T.line}`,
          opacity: enter * leave,
          translate: `0 ${(1 - enter) * 30}px`,
        }}
      >
        {!phone && (
          <div style={{ height: 44, display: "flex", alignItems: "center", gap: 8, padding: "0 18px", background: T.paper2, borderBottom: `1px solid ${T.line}` }}>
            {[0, 1, 2].map((i) => (
              <span key={i} style={{ width: 12, height: 12, borderRadius: 6, background: T.lineStrong }} />
            ))}
            <span style={{ marginLeft: 18, fontFamily: MONO, fontSize: 15, color: T.muted }}>trybalcon.vercel.app</span>
          </div>
        )}
        <div style={{ position: "absolute", inset: phone ? 0 : "44px 0 0 0", overflow: "hidden" }}>
          <div style={{ position: "absolute", inset: 0, transformOrigin: `${zx * 100}% ${zy * 100}%`, scale: String(zs) }}>
            {file ? (
              <OffthreadVideo src={staticFile(`rec/${file}`)} muted style={{ width: "100%", height: "100%", objectFit: "cover" }} />
            ) : (
              <Placeholder rec={rec} phone={phone} />
            )}
            {clicks.map((k, i) => {
              const at = k.t * FPS;
              const r = interpolate(f, [at, at + 18], [0, 1], clamp);
              return (
                <div
                  key={i}
                  style={{
                    position: "absolute",
                    left: `${k.x * 100}%`,
                    top: `${k.y * 100}%`,
                    width: 64,
                    height: 64,
                    margin: "-32px 0 0 -32px",
                    borderRadius: 32,
                    border: `3px solid ${T.brass}`,
                    scale: String(0.3 + r),
                    opacity: f >= at ? 1 - r : 0,
                  }}
                />
              );
            })}
            {showPointer && <Pointer x={px} y={py} phone={phone} pressed={clicks.some((k) => f >= k.t * FPS && f < k.t * FPS + 6)} />}
          </div>
        </div>
      </div>
    </Stage>
  );
}

function Pointer({ x, y, phone, pressed }: { x: number; y: number; phone: boolean; pressed: boolean }) {
  if (phone) {
    return <div style={{ position: "absolute", left: `${x * 100}%`, top: `${y * 100}%`, width: 46, height: 46, margin: "-23px 0 0 -23px", borderRadius: 23, background: "rgba(20,17,15,0.22)", border: "2px solid rgba(255,255,255,0.9)", scale: pressed ? "0.85" : "1" }} />;
  }
  return (
    <svg viewBox="0 0 24 24" width={34} height={34} style={{ position: "absolute", left: `${x * 100}%`, top: `${y * 100}%`, margin: "-3px 0 0 -5px", scale: pressed ? "0.88" : "1", filter: "drop-shadow(0 2px 3px rgba(20,17,15,0.3))" }}>
      <path d="M5 3 L19 12 L12.5 13.5 L16 20.5 L13.5 21.5 L10 14.5 L5 19 Z" fill={T.ink} stroke={T.card} strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  );
}

/** Stands in for a clip until it is recorded: what to capture, and for how long. */
function Placeholder({ rec, phone }: { rec: Rec; phone: boolean }) {
  return (
    <div style={{ position: "absolute", inset: 0, background: `repeating-linear-gradient(135deg, ${T.card} 0 22px, ${T.paper} 22px 44px)`, display: "flex", alignItems: "center", justifyContent: "center", padding: phone ? 36 : 120 }}>
      <div style={{ maxWidth: phone ? 300 : 900, background: T.card, border: `1px solid ${T.lineStrong}`, borderRadius: 16, padding: phone ? 22 : 40 }}>
        <Kicker style={{ fontSize: phone ? 14 : 18 }}>{`Placeholder, ${rec.id}, ${rec.dur} s`}</Kicker>
        <div style={{ fontFamily: SERIF, fontSize: phone ? 30 : 48, margin: "10px 0 12px", lineHeight: 1.1 }}>{rec.title}</div>
        <div style={{ fontFamily: MONO, fontSize: phone ? 13 : 18, color: T.muted, marginBottom: 10 }}>{rec.page}</div>
        <div style={{ fontSize: phone ? 16 : 24, lineHeight: 1.4, color: T.ink }}>{rec.action}</div>
      </div>
    </div>
  );
}
