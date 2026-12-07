import { Easing, interpolate, useCurrentFrame } from "remotion";
import { COPY } from "../../apps/web/src/copy";
import { useFonts } from "./Fonts";
import { THEMES, SERIF, type ThemeName } from "./theme";
import { Button, Check, Phone, Tap, TopBar } from "./ui";

const ease = Easing.bezier(0.16, 1, 0.3, 1);
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

// Demo dates only: the loop is drawn from Balcon's screens, not a recording of a real run.
const DUE_BEFORE = "14 Jan 2027, 09:00";
const DUE_AFTER = "13 Feb 2027, 09:00";

/**
 * Section 03, The shift: the owner's check-in panel, one tap, "Checked in.".
 * 8 s at 30 fps; the last second returns to the first frame so it loops cleanly.
 */
export function CheckInLoop({ theme, bare = false }: { theme: ThemeName; bare?: boolean }) {
  useFonts();
  const t = THEMES[theme];
  const f = useCurrentFrame();

  const tap = interpolate(f, [28, 58], [0, 1], clamp);
  const press = interpolate(f, [42, 47, 54], [1, 0.96, 1], clamp);
  const busy = f >= 47 && f < 84;
  const done = interpolate(f, [84, 108], [0, 1], { ...clamp, easing: ease });
  const swap = interpolate(f, [100, 116], [0, 1], { ...clamp, easing: ease });
  const back = interpolate(f, [206, 236], [0, 1], { ...clamp, easing: Easing.inOut(Easing.cubic) });
  const shown = done * (1 - back);
  const after = swap * (1 - back);

  return (
    <Phone t={t} bare={bare}>
      <TopBar t={t} />
      <div style={{ padding: "28px 22px" }}>
        <h2 style={{ fontFamily: SERIF, fontWeight: 400, fontSize: 36, lineHeight: 1.08, letterSpacing: "-0.01em", margin: "0 0 14px" }}>
          {COPY.checkInTitle}
        </h2>
        <Swap a={COPY.nextDue(DUE_BEFORE)} b={COPY.nextDue(DUE_AFTER)} p={after} />
        <Swap a={COPY.oneTap.left(5)} b={COPY.oneTap.left(4)} p={after} />
        <div style={{ margin: "4px 0 0" }}>
          <Button t={t} style={{ scale: String(press), opacity: busy ? 0.45 : 1, minWidth: 120 }}>
            {COPY.oneTap.checkIn}
          </Button>
        </div>
        <div style={{ marginTop: 14 }}>
          <Button t={t}>{COPY.checkIn}</Button>
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            marginTop: 26,
            padding: "14px 16px",
            borderRadius: 12,
            border: `1px solid ${t.line}`,
            background: t.card,
            opacity: shown,
            translate: `0 ${(1 - done) * 10}px`,
          }}
        >
          <Check t={t} p={done} />
          <span style={{ fontSize: 17, fontWeight: 500 }}>{COPY.oneTap.checkedIn}</span>
        </div>
      </div>
      <Tap t={t} x={82} y={286} p={tap} />
    </Phone>
  );
}

/** One line of text that crossfades from a to b as p goes from 0 to 1. */
function Swap({ a, b, p }: { a: string; b: string; p: number }) {
  return (
    <div style={{ display: "grid", margin: "0 0 12px" }}>
      <p style={{ gridArea: "1 / 1", margin: 0, opacity: 1 - p }}>{a}</p>
      <p style={{ gridArea: "1 / 1", margin: 0, opacity: p }}>{b}</p>
    </div>
  );
}
