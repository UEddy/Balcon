import { AbsoluteFill, Html5Audio, Sequence, interpolate, staticFile, useCurrentFrame } from "remotion";
import { COPY } from "../../../apps/web/src/copy";
import { useFonts } from "../Fonts";
import { MONO, SERIF } from "../theme";
import { CutPaper } from "./CutPaper";
import { MEDIA } from "./media";
import { ChapterBar, clamp, ease, Kicker, Kinetic, Mark, Stage, T } from "./parts";
import { Recording } from "./Recording";
import { COMPONENTS, COMPONENTS_FROM, COMPONENT_DUR, RECORDINGS, VOICEOVER, s } from "./timeline";

const L = COPY.landing;

/** 1 Problem (0 to 25 s): kinetic type, cut paper, the second line. */
function Problem() {
  const f = useCurrentFrame();
  const firstOut = interpolate(f, [s(8.2), s(9)], [1, 0], clamp);
  const secondIn = s(17.5);
  return (
    <Stage>
      <Sequence durationInFrames={s(9)}>
        <AbsoluteFill style={{ justifyContent: "center", paddingLeft: 200, opacity: firstOut }}>
          <Kinetic text={L.before.title} start={12} gap={7} />
        </AbsoluteFill>
      </Sequence>
      <Sequence from={s(8.5)} durationInFrames={s(10)}>
        <CutPaper fadeAt={s(7.6)} />
      </Sequence>
      <Sequence from={secondIn} durationInFrames={s(7.5)}>
        <AbsoluteFill style={{ justifyContent: "center", paddingLeft: 200 }}>
          <Kinetic text="When we're gone, that knowledge goes with us." gap={6} size={112} />
        </AbsoluteFill>
      </Sequence>
    </Stage>
  );
}

/** 3 Proof, second part (114 to 135 s): each Concordium component and where Balcon uses it. */
function Components() {
  const f = useCurrentFrame();
  const per = s(COMPONENT_DUR);
  return (
    <Stage>
      <div style={{ position: "absolute", left: 200, top: 150 }}>
        <Kicker>Built on Concordium</Kicker>
      </div>
      {COMPONENTS.map((c, i) => {
        const at = i * per;
        const p = interpolate(f, [at, at + 20], [0, 1], { ...clamp, easing: ease });
        const out = interpolate(f, [at + per - 12, at + per], [1, 0], clamp);
        return (
          <div key={c.name} style={{ position: "absolute", left: 200, top: 260, width: 1400, opacity: f >= at && f < at + per ? p * out : 0, translate: `0 ${(1 - p) * 40}px` }}>
            <div style={{ fontFamily: SERIF, fontSize: 150, lineHeight: 1, letterSpacing: "-0.015em" }}>{c.name}</div>
            <div style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 64, color: T.brassDeep, margin: "14px 0 40px" }}>{c.what}</div>
            <div style={{ width: interpolate(f, [at + 10, at + 40], [0, 160], { ...clamp, easing: ease }), height: 3, background: T.brass, marginBottom: 34 }} />
            <div style={{ fontSize: 40, lineHeight: 1.35, maxWidth: 1180, color: T.ink }}>{c.where}</div>
          </div>
        );
      })}
      <div style={{ position: "absolute", right: 200, top: 150, fontFamily: MONO, fontSize: 22, color: T.muted, letterSpacing: "0.1em" }}>
        {`${Math.min(COMPONENTS.length, Math.floor(f / per) + 1)} / ${COMPONENTS.length}`}
      </div>
    </Stage>
  );
}

/** 4 Balcon (135 to 150 s): the mark draws, the line, the address. */
function Outro() {
  const f = useCurrentFrame();
  const draw = interpolate(f, [8, 62], [0, 1], { ...clamp, easing: ease });
  const line = interpolate(f, [70, 100], [0, 1], { ...clamp, easing: ease });
  const url = interpolate(f, [110, 135], [0, 1], { ...clamp, easing: ease });
  return (
    <Stage style={{ alignItems: "center", justifyContent: "center", textAlign: "center" }}>
      <Mark p={draw} size={260} />
      <div style={{ fontFamily: SERIF, fontSize: 96, lineHeight: 1.05, marginTop: 56, opacity: line, translate: `0 ${(1 - line) * 24}px` }}>
        {L.title} <em style={{ color: T.brassDeep }}>{L.titleEm}</em>
        {L.titleEnd}
      </div>
      <div style={{ fontFamily: MONO, fontSize: 34, letterSpacing: "0.04em", color: T.ink, marginTop: 44, opacity: url }}>trybalcon.vercel.app</div>
    </Stage>
  );
}

/**
 * The Balcon promo: about 2 minutes 30 seconds, 1920 by 1080, light only.
 * Problem, How it works, Proof, Balcon, with a brass chapter bar throughout.
 */
export function Promo() {
  useFonts();
  return (
    <AbsoluteFill style={{ background: T.paper }}>
      <Sequence name="Problem" durationInFrames={s(25)}>
        <Problem />
      </Sequence>
      {RECORDINGS.map((r, i) => (
        <Sequence key={r.id} name={r.id} from={s(r.from)} durationInFrames={s(r.dur)}>
          <Recording rec={r} kicker={r.from < 100 ? `${String(i + 1).padStart(2, "0")} How it works` : "Proof"} />
        </Sequence>
      ))}
      <Sequence name="Components" from={s(COMPONENTS_FROM)} durationInFrames={s(135 - COMPONENTS_FROM)}>
        <Components />
      </Sequence>
      <Sequence name="Outro" from={s(135)} durationInFrames={s(15)}>
        <Outro />
      </Sequence>
      <ChapterBar />
      {VOICEOVER.map((v) => {
        const file = MEDIA.voiceover[v.id];
        return file ? (
          <Sequence key={v.id} name={v.id} from={s(v.at)}>
            <Html5Audio src={staticFile(`vo/${file}`)} />
          </Sequence>
        ) : null;
      })}
    </AbsoluteFill>
  );
}
