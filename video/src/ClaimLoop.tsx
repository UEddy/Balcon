import { Easing, interpolate, useCurrentFrame } from "remotion";
import { COPY } from "../../apps/web/src/copy";
import { useFonts } from "./Fonts";
import { SERIF, THEMES, type Theme, type ThemeName } from "./theme";
import { Check, Phone, TopBar } from "./ui";

const ease = Easing.bezier(0.16, 1, 0.3, 1);
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/**
 * Section 04, After: the heir's "Prove it's you" step. The pairing code is
 * scanned, the proof is checked, and the screen ends on "Claim confirmed".
 * Only Balcon's own screen is drawn; the ID app itself is never shown.
 * 8 s at 30 fps; the last second returns to the first frame.
 */
export function ClaimLoop({ theme, bare = false }: { theme: ThemeName; bare?: boolean }) {
  useFonts();
  const t = THEMES[theme];
  const f = useCurrentFrame();

  const scan = interpolate(f, [18, 74], [0, 1], clamp);
  const pairOut = interpolate(f, [78, 92], [0, 1], { ...clamp, easing: ease });
  const connected = interpolate(f, [88, 104], [0, 1], clamp);
  const checking = interpolate(f, [104, 112, 140, 148], [0, 1, 1, 0], clamp);
  const done = interpolate(f, [146, 172], [0, 1], { ...clamp, easing: ease });
  const back = interpolate(f, [206, 236], [0, 1], { ...clamp, easing: Easing.inOut(Easing.cubic) });

  const pair = Math.max(1 - pairOut, back);
  const mid = connected * (1 - back);
  const end = done * (1 - back);

  return (
    <Phone t={t} bare={bare}>
      <TopBar t={t} />
      <div style={{ padding: "28px 22px", position: "relative" }}>
        <h2 style={{ fontFamily: SERIF, fontWeight: 400, fontSize: 36, lineHeight: 1.08, letterSpacing: "-0.01em", margin: "0 0 14px" }}>
          {COPY.heirFlow.prove}
        </h2>
        <div style={{ opacity: pair }}>
          <p style={{ margin: "0 0 18px", color: t.muted }}>{COPY.idAppScan}</p>
          <Code t={t} scan={f < 78 ? scan : 0} />
        </div>
        <div style={{ position: "absolute", top: 92, left: 22, right: 22, opacity: mid }}>
          <p style={{ display: "flex", alignItems: "center", gap: 10, margin: "0 0 12px" }}>
            <span style={{ width: 8, height: 8, borderRadius: 99, background: t.brass }} />
            {COPY.idAppConnected}
          </p>
          <p style={{ margin: 0, color: t.muted, opacity: checking }}>{COPY.heirSteps.checking}</p>
          <div
            style={{
              marginTop: -24,
              padding: "20px 18px",
              borderRadius: 14,
              border: `1px solid ${t.line}`,
              background: t.card,
              opacity: end,
              translate: `0 ${(1 - done) * 12}px`,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 10 }}>
              <Check t={t} p={done} size={32} />
              <span style={{ fontFamily: SERIF, fontSize: 30, lineHeight: 1.1 }}>{COPY.claimDone}</span>
            </div>
            <p style={{ margin: 0, color: t.muted }}>{COPY.releaseAfterWait}</p>
          </div>
        </div>
      </div>
    </Phone>
  );
}

/** A pairing code of Balcon's own drawing (decorative, not scannable), with brass scan corners and a sweep. */
function Code({ t, scan }: { t: Theme; scan: number }) {
  const n = 25;
  const cells: [number, number][] = [];
  let s = 7;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      s = (s * 1103515245 + 12345) % 2147483648;
      const finder = (x < 8 && y < 8) || (x >= n - 8 && y < 8) || (x < 8 && y >= n - 8);
      if (!finder && s % 100 < 48) cells.push([x, y]);
    }
  const finders = [
    [0, 0],
    [n - 7, 0],
    [0, n - 7],
  ];
  const size = 220;
  const sweepY = scan > 0 ? (scan * 2) % 1 : -1;
  return (
    <div style={{ position: "relative", width: size + 32, height: size + 32, padding: 16, background: "#ffffff", borderRadius: 14, border: `1px solid ${t.line}` }}>
      <svg viewBox={`0 0 ${n} ${n}`} style={{ width: size, height: size, display: "block" }} shapeRendering="crispEdges" aria-hidden="true">
        {cells.map(([x, y]) => (
          <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill="#14110f" />
        ))}
        {finders.map(([x, y]) => (
          <g key={`${x}-${y}`}>
            <rect x={x! + 0.5} y={y! + 0.5} width={6} height={6} fill="none" stroke="#14110f" strokeWidth={1} />
            <rect x={x! + 2} y={y! + 2} width={3} height={3} fill="#14110f" />
          </g>
        ))}
      </svg>
      {scan > 0 && (
        <>
          {[
            { left: 0, top: 0, borderWidth: "3px 0 0 3px" },
            { right: 0, top: 0, borderWidth: "3px 3px 0 0" },
            { left: 0, bottom: 0, borderWidth: "0 0 3px 3px" },
            { right: 0, bottom: 0, borderWidth: "0 3px 3px 0" },
          ].map((c, i) => (
            <span key={i} style={{ position: "absolute", width: 34, height: 34, borderStyle: "solid", borderColor: t.brass, borderRadius: 6, ...c }} />
          ))}
          <span
            style={{
              position: "absolute",
              left: 16,
              right: 16,
              top: 16 + sweepY * size,
              height: 2,
              background: t.brass,
              boxShadow: `0 0 12px 2px ${t.brass}`,
              opacity: sweepY < 0 ? 0 : 0.9,
            }}
          />
        </>
      )}
    </div>
  );
}
