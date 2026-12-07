import type { ReactNode } from "react";
import { AbsoluteFill, Html5Audio, interpolate, Sequence, staticFile, useCurrentFrame } from "remotion";
import { COPY } from "../../../apps/web/src/copy";
import { useFonts } from "../Fonts";
import { MONO, SERIF } from "../theme";
import { Drawer, Gold, Key, Locked, PhoneShape, Piece } from "./CutPaper";
import { DOC_MASKED, RUN, short } from "./data";
import { ChapterBar, clamp, ease, Kicker, Kinetic, Mark, Stage, T } from "./parts";
import { typed, type Snap } from "./Screen";
import { BotChat, Clock, Desktop, Mobile } from "./Shots";
import { CUE, FPS, s, TOTAL, VO_FILE } from "./timeline";
import bot from "./screens/bot.json";
import valuablesEmpty from "./screens/owner-valuables-empty.json";
import valuablesFilled from "./screens/owner-valuables-filled.json";
import valuablesConfirm from "./screens/owner-valuables-confirm.json";
import ownerCreated from "./screens/owner-created.json";
import phoneCheckin from "./screens/phone-checkin.json";
import phoneCheckedIn from "./screens/phone-checked-in.json";
import clockUrgent from "./screens/clock-urgent.json";
import clockOverdue from "./screens/clock-overdue.json";
import clockOpen from "./screens/clock-open.json";
import heirOpen from "./screens/heir-open.json";
import heirPair from "./screens/heir-pair.json";
import heirWaiting from "./screens/heir-waiting.json";
import heirClaimed from "./screens/heir-claimed.json";
import heirNoMatch from "./screens/heir-nomatch.json";
import heirReleased from "./screens/heir-released.json";
import heirPlan from "./screens/heir-plan.json";

const L = COPY.landing;
const APP = "trybalcon.vercel.app/app";
const HEIR = `trybalcon.vercel.app/heir?v=${RUN.contract}`;
const NOTE = "Demo note: the gold is in a safe deposit box at the bank on Main Street. The key is in the blue folder.";

/** A shot from one cue to the next, in seconds of the whole video. */
function Shot({ from, to, name, children }: { from: number; to: number; name: string; children: ReactNode }) {
  return (
    <Sequence name={name} from={s(from)} durationInFrames={s(to) - s(from)}>
      {children}
    </Sequence>
  );
}

/** Typing, one character every `per` seconds from `start`. */
function typing(text: string, start: number, per = 0.035) {
  return (f: number) => text.slice(0, Math.max(0, Math.floor((f / FPS - start) / per)));
}

/** One word or line of the problem, large, with its cut-paper piece. */
function Beat({ text, piece, size = 150 }: { text: string; piece?: ReactNode; size?: number }) {
  const f = useCurrentFrame();
  const p = interpolate(f, [0, 10], [0, 1], { ...clamp, easing: ease });
  return (
    <Stage>
      <div style={{ position: "absolute", left: 200, top: 0, bottom: 120, display: "flex", alignItems: "center" }}>
        <div style={{ fontFamily: SERIF, fontSize: size, lineHeight: 1.02, letterSpacing: "-0.015em", maxWidth: 1000, opacity: p, translate: `0 ${(1 - p) * 40}px` }}>{text}</div>
      </div>
      {piece && <div style={{ position: "absolute", right: 260, top: 0, bottom: 120, display: "flex", alignItems: "center" }}>{piece}</div>}
    </Stage>
  );
}

function Problem() {
  const c = CUE;
  return (
    <>
      <Shot name="heads" from={0} to={c.bank}>
        <Stage style={{ justifyContent: "center", paddingLeft: 200, paddingBottom: 120 }}>
          <Kinetic text={L.before.title} start={2} gap={5} />
        </Stage>
      </Shot>
      <Shot name="bank" from={c.bank} to={c.drawer}>
        <Beat text="Which bank," piece={<Piece rot={-5}><Gold /></Piece>} />
      </Shot>
      <Shot name="drawer" from={c.drawer} to={c.app}>
        <Beat text="drawer," piece={<Piece rot={6}><Drawer /></Piece>} />
      </Shot>
      <Shot name="app" from={c.app} to={c.password}>
        <Beat text="app," piece={<Piece rot={9}><PhoneShape /></Piece>} />
      </Shot>
      <Shot name="password" from={c.password} to={c.savings}>
        <Beat text="password." piece={<Piece rot={-12}><Key /></Piece>} />
      </Shot>
      <Shot name="savings" from={c.savings} to={c.crypto}>
        <Beat text="Savings in a bank," size={120} piece={<Piece rot={-5}><Gold /></Piece>} />
      </Shot>
      <Shot name="crypto" from={c.crypto} to={c.gone}>
        <Beat text="crypto locked in a wallet." size={120} piece={<Piece rot={4}><Locked /></Piece>} />
      </Shot>
      <Shot name="gone" from={c.gone} to={c.starts}>
        <Stage style={{ justifyContent: "center", paddingLeft: 200, paddingBottom: 120 }}>
          <Kinetic text="When we're gone, that knowledge goes with us." gap={4} size={112} />
        </Stage>
      </Shot>
    </>
  );
}

function Setup() {
  const c = CUE;
  const name = typing("Demo gold", 0.35, 0.06);
  const note = typing(NOTE, 2.4, 0.022);
  const doc = typing(DOC_MASKED, 0.5, 0.11);
  return (
    <>
      <Shot name="starts" from={c.starts} to={c.add}>
        <Stage>
          <Desktop snap={valuablesEmpty as Snap} url={`${APP}/setup/valuables`} cam={[{ t: 0, s: 1 }, { t: 0.9, s: 1.35, x: 720, y: 300 }]} />
        </Stage>
      </Shot>
      <Shot name="add" from={c.add} to={c.nameHeir}>
        <Stage>
          <AddValuable name={name} note={note} />
        </Stage>
      </Shot>
      <Shot name="nameHeir" from={c.nameHeir} to={c.nameHeir + 3}>
        <Stage>
          <Typed snap={valuablesFilled as Snap} scroll={560} field="input[autocomplete='off']" text={doc} others={{ textarea: NOTE }} cam={{ x: 705, y: 852 }} />
        </Stage>
      </Shot>
      <Shot name="matchBy" from={c.nameHeir + 3} to={c.confirm}>
        <Stage>
          <Desktop snap={valuablesConfirm as Snap} url={`${APP}/setup/valuables`} scroll={[{ t: 0, y: 1000 }]} cam={[{ t: 0, s: 1.15, x: 720, y: 1330 }, { t: 2.5, s: 1.5, x: 720, y: 1330 }]} />
        </Stage>
      </Shot>
      <Shot name="confirm" from={c.confirm} to={c.confirm + 1}>
        <Stage>
          <Desktop snap={valuablesConfirm as Snap} url={`${APP}/setup/valuables`} scroll={[{ t: 0, y: 1000 }]} cam={[{ t: 0, s: 1.3, x: 720, y: 1420 }]} taps={[{ t: 0.55, x: 540, y: 1477 }]} />
        </Stage>
      </Shot>
      <Shot name="created" from={c.confirm + 1} to={c.checkIn}>
        <Stage>
          <Desktop snap={ownerCreated as Snap} url={`${APP}/valuables`} cam={[{ t: 0, s: 1.3, x: 700, y: 190 }]} />
        </Stage>
      </Shot>
    </>
  );
}

/** The add form: the name typed, then down to the note, typed and sealed in the browser. */
function AddValuable({ name, note }: { name: (f: number) => string; note: (f: number) => string }) {
  const f = useCurrentFrame();
  return (
    <Desktop
      snap={valuablesFilled as Snap}
      url={`${APP}/setup/valuables`}
      scroll={[{ t: 0, y: 330 }, { t: 1.6, y: 330 }, { t: 2.2, y: 800 }]}
      cam={[{ t: 0, s: 1.25, x: 705, y: 568 }, { t: 1.6, s: 1.25, x: 705, y: 568 }, { t: 2.2, s: 1.25, x: 705, y: 1158 }]}
      edit={(d) => {
        typed("input[data-shortcut='new']", name(f))(d);
        typed("input[autocomplete='off']", "")(d);
        typed("textarea", note(f))(d);
      }}
    />
  );
}

/** One field being typed, the rest of the form as captured. */
function Typed({ snap, scroll, field, text, others, cam }: { snap: Snap; scroll: number; field: string; text: (f: number) => string; others: Record<string, string>; cam: { x: number; y: number } }) {
  const f = useCurrentFrame();
  return (
    <Desktop
      snap={snap}
      url={`${APP}/setup/valuables`}
      scroll={[{ t: 0, y: scroll }]}
      cam={[{ t: 0, s: 1.25, ...cam }, { t: 2.5, s: 1.5, ...cam }]}
      edit={(d) => {
        for (const [sel, v] of Object.entries(others)) typed(sel, v)(d);
        typed(field, text(f))(d);
      }}
    />
  );
}

function CheckIn() {
  const c = CUE;
  return (
    <>
      <Shot name="checkIn" from={c.checkIn} to={c.checkIn + 1.9}>
        <Stage>
          <Mobile snap={phoneCheckin as Snap} cam={[{ t: 0, s: 1 }, { t: 0.8, s: 1.2, y: 700 }]} taps={[{ t: 1.4, x: 126, y: 801 }]} />
        </Stage>
      </Shot>
      <Shot name="checkedIn" from={c.checkIn + 1.9} to={c.deviceKey}>
        <Stage>
          <Mobile snap={phoneCheckedIn as Snap} cam={[{ t: 0, s: 1.2, y: 300 }]} />
        </Stage>
      </Shot>
      <Shot name="deviceKey" from={c.deviceKey} to={c.reminder}>
        <Stage>
          <Mobile snap={phoneCheckedIn as Snap} cam={[{ t: 0, s: 1.25, y: 124 }, { t: 1.2, s: 1.75, x: 206, y: 124 }]} />
        </Stage>
      </Shot>
      <Shot name="reminder" from={c.reminder} to={c.stop}>
        <Stage>
          <BotChat who="Your phone" messages={[{ t: 0.4, time: "17:20", text: bot.reminder, buttons: [bot.openBalcon] }]} />
        </Stage>
      </Shot>
    </>
  );
}

function Stops() {
  const c = CUE;
  const zero = 1.6;
  return (
    <>
      <Shot name="stop" from={c.stop} to={c.opens}>
        <Stage>
          <Clock from="17:20:20" to={RUN.deadline} start={0.1} end={zero} label="Check-in deadline" style={{ position: "absolute", left: 140, top: 110 }} />
          <ClockPanel switchAt={zero} />
        </Stage>
      </Shot>
      <Shot name="opens" from={c.opens} to={c.tellsHeir}>
        <Stage>
          <Clock from={RUN.deadline} to={RUN.claimsOpened} start={0} end={0.9} label="Claims opened by Balcon" style={{ position: "absolute", left: 140, top: 110 }} />
          <div style={{ position: "absolute", inset: 0, top: 150 }}>
            <Desktop snap={clockOpen as Snap} url={`${APP}/checkin`} k={0.66} cam={[{ t: 0, s: 1.05, x: 720, y: 260 }]} />
          </div>
        </Stage>
      </Shot>
      <Shot name="tellsHeir" from={c.tellsHeir} to={c.nothingMoves}>
        <Stage>
          <BotChat who="The heir's phone" messages={[{ t: 0.4, time: "17:21", text: bot.leftToYou, buttons: [bot.accept, bot.decline] }]} />
        </Stage>
      </Shot>
    </>
  );
}

/** The owner's check-in panel: "less than a minute left", then overdue as the clock passes the deadline. */
function ClockPanel({ switchAt }: { switchAt: number }) {
  const f = useCurrentFrame();
  const snap = (f < switchAt * FPS ? clockUrgent : clockOverdue) as Snap;
  return (
    <div style={{ position: "absolute", inset: 0, top: 150 }}>
      <Desktop key={f < switchAt * FPS ? "a" : "b"} snap={snap} url={`${APP}/checkin`} k={0.66} cam={[{ t: 0, s: 1.05, x: 720, y: 260 }]} />
    </div>
  );
}

function Waiting() {
  const c = CUE;
  return (
    <>
      <Shot name="nothingMoves" from={c.nothingMoves} to={c.comeBack}>
        <Stage>
          <Desktop snap={heirOpen as Snap} url={HEIR} scroll={[{ t: 0, y: 520 }]} cam={[{ t: 0, s: 1.2, x: 560, y: 780 }, { t: 3, s: 1.45, x: 560, y: 780 }]} />
        </Stage>
      </Shot>
      <Shot name="comeBack" from={c.comeBack} to={c.proof}>
        <Stage>
          <Clock from={RUN.claimsOpened} to="17:22:40" start={0} end={3.2} label="Waiting period, 2 minutes" style={{ position: "absolute", left: 140, top: 110 }} />
          <div style={{ position: "absolute", inset: 0, top: 150 }}>
            <Desktop snap={clockOpen as Snap} url={`${APP}/checkin`} k={0.66} cam={[{ t: 0, s: 1.05, x: 720, y: 300 }]} />
          </div>
        </Stage>
      </Shot>
    </>
  );
}

function Proof() {
  const c = CUE;
  return (
    <>
      <Shot name="proof" from={c.proof} to={c.compares}>
        <Stage>
          <Desktop snap={heirPair as Snap} url={HEIR} scroll={[{ t: 0, y: 700 }]} cam={[{ t: 0, s: 1.15, x: 520, y: 1150 }, { t: 2.5, s: 1.4, x: 420, y: 1150 }]} />
        </Stage>
      </Shot>
      <Shot name="approve" from={c.compares} to={c.compares + 1.9}>
        <Stage>
          <Desktop snap={heirWaiting as Snap} url={HEIR} scroll={[{ t: 0, y: 760 }]} cam={[{ t: 0, s: 1.4, x: 520, y: 1105 }]} />
        </Stage>
      </Shot>
      <Shot name="compares" from={c.compares + 1.9} to={c.compares + 3.6}>
        <Stage>
          <Desktop snap={heirWaiting as Snap} url={HEIR} cam={[{ t: 0, s: 1.45, x: 520, y: 262 }]} />
        </Stage>
      </Shot>
      <Shot name="claimed" from={c.compares + 3.6} to={c.differs}>
        <Stage>
          <Desktop snap={heirClaimed as Snap} url={HEIR} scroll={[{ t: 0, y: 760 }]} cam={[{ t: 0, s: 1.2, x: 600, y: 1180 }, { t: 2, s: 1.3, x: 600, y: 1180 }]} />
        </Stage>
      </Shot>
      <Shot name="differs" from={c.differs} to={c.release}>
        <Stage>
          <Desktop snap={heirNoMatch as Snap} url={HEIR} scroll={[{ t: 0, y: 760 }]} cam={[{ t: 0, s: 1.25, x: 520, y: 1142 }, { t: 2, s: 1.55, x: 520, y: 1142 }]} />
        </Stage>
      </Shot>
    </>
  );
}

function Handover() {
  const c = CUE;
  return (
    <>
      <Shot name="release" from={c.release} to={c.plan}>
        <Stage>
          <Desktop snap={heirReleased as Snap} url={HEIR} scroll={[{ t: 0, y: 520 }]} cam={[{ t: 0, s: 1.2, x: 560, y: 790 }, { t: 2.5, s: 1.45, x: 560, y: 790 }]} taps={[{ t: 5.3, x: 660, y: 816 }]} />
        </Stage>
      </Shot>
      <Shot name="plan" from={c.plan} to={c.testnet}>
        <Stage>
          <Desktop snap={heirPlan as Snap} url={HEIR} scroll={[{ t: 0, y: 1080 }, { t: 3.2, y: 1080 }, { t: 5.2, y: 1420 }, { t: 7.4, y: 1560 }]} cam={[{ t: 0, s: 1.15, x: 560 }]} />
        </Stage>
      </Shot>
    </>
  );
}

/** Every step on testnet: the run's own transactions, in the site's mono. */
function Records() {
  const f = useCurrentFrame();
  const rows: [string, string][] = [
    ["Valuables contract", RUN.contract],
    ["Created", short(RUN.created)],
    ["Valuables saved", short(RUN.saved)],
    ["One-tap check-in", short(RUN.checkIn)],
    ["Claims opened by Balcon", `${RUN.claimsOpened} UTC, deadline ${RUN.deadline}`],
    ["Proof request", RUN.proofRequest],
    ["Claim", RUN.claim],
    ["Release", RUN.release],
  ];
  return (
    <Stage>
      <div style={{ position: "absolute", left: 200, top: 110 }}>
        <Kicker>testnet.ccdscan.io</Kicker>
        <div style={{ fontFamily: SERIF, fontSize: 84, marginTop: 10 }}>Every step is on testnet</div>
      </div>
      <div style={{ position: "absolute", left: 200, top: 330, width: 1520 }}>
        {rows.map(([k, v], i) => {
          const p = interpolate(f, [8 + i * 5, 18 + i * 5], [0, 1], { ...clamp, easing: ease });
          const placeholder = v.startsWith("PLACEHOLDER");
          return (
            <div key={k} style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", padding: "16px 0", borderBottom: `1px solid ${T.line}`, opacity: p, translate: `${(1 - p) * 30}px 0` }}>
              <span style={{ fontSize: 32 }}>{k}</span>
              <span style={{ fontFamily: MONO, fontSize: 30, color: placeholder ? T.brassDeep : T.ink, border: placeholder ? `2px dashed ${T.brass}` : "none", padding: placeholder ? "2px 10px" : 0 }}>{v}</span>
            </div>
          );
        })}
      </div>
    </Stage>
  );
}

/** The four Concordium pieces, one quick beat each. */
function Component({ name, what, detail, badge }: { name: string; what: string; detail: string[]; badge?: boolean }) {
  const f = useCurrentFrame();
  const p = interpolate(f, [0, 10], [0, 1], { ...clamp, easing: ease });
  return (
    <Stage>
      <div style={{ position: "absolute", left: 200, top: 250, opacity: p, translate: `0 ${(1 - p) * 30}px` }}>
        <Kicker>Built on Concordium</Kicker>
        <div style={{ fontFamily: SERIF, fontSize: 150, lineHeight: 1, letterSpacing: "-0.015em", marginTop: 18 }}>{name}</div>
        <div style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 60, color: T.brassDeep, margin: "12px 0 36px" }}>{what}</div>
        {badge && (
          <div style={{ display: "inline-flex", alignItems: "center", gap: 12, border: `2px solid ${T.brass}`, borderRadius: 999, padding: "10px 24px 10px 16px", fontSize: 32, color: T.brassDeep, marginBottom: 26 }}>
            <svg width={30} height={30} viewBox="0 0 24 24">
              <circle cx="12" cy="12" r="11" fill={T.brass} />
              <path d="m7 12.4 3.2 3.2L17 8.8" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Verified
          </div>
        )}
        {detail.map((d) => (
          <div key={d} style={{ fontFamily: MONO, fontSize: 30, color: d.includes("PLACEHOLDER") ? T.brassDeep : T.muted, marginTop: 8 }}>
            {d}
          </div>
        ))}
      </div>
    </Stage>
  );
}

function Outro() {
  const f = useCurrentFrame();
  const draw = interpolate(f, [4, 40], [0, 1], { ...clamp, easing: ease });
  const line = interpolate(f, [s(CUE.line - CUE.balcon) - 4, s(CUE.line - CUE.balcon) + 16], [0, 1], { ...clamp, easing: ease });
  return (
    <Stage style={{ alignItems: "center", justifyContent: "center", textAlign: "center", paddingBottom: 80 }}>
      <Mark p={draw} size={260} />
      <div style={{ fontFamily: SERIF, fontSize: 96, lineHeight: 1.05, marginTop: 56, opacity: line, translate: `0 ${(1 - line) * 24}px` }}>
        {L.title} <em style={{ color: T.brassDeep }}>{L.titleEm}</em>
        {L.titleEnd}
      </div>
      <div style={{ fontFamily: MONO, fontSize: 34, letterSpacing: "0.04em", color: T.ink, marginTop: 44, opacity: line }}>trybalcon.vercel.app</div>
    </Stage>
  );
}

/**
 * The Balcon promo, timed to its voiceover: 1920 by 1080, light only. The app
 * scenes are the real web app's screens (see Screen.tsx), with the testnet
 * run's data; the chapter bar runs along the bottom.
 */
export function Promo() {
  useFonts();
  const c = CUE;
  return (
    <AbsoluteFill style={{ background: T.paper }}>
      <Problem />
      <Setup />
      <CheckIn />
      <Stops />
      <Waiting />
      <Proof />
      <Handover />
      <Shot name="testnet" from={c.testnet} to={c.beatId}>
        <Records />
      </Shot>
      <Shot name="concordiumId" from={c.beatId} to={c.beatSponsored}>
        <Component name="Concordium ID" what="zero-knowledge proof" detail={[`document number ${DOC_MASKED}`]} />
      </Shot>
      <Shot name="sponsored" from={c.beatSponsored} to={c.beatX402}>
        <Component name="Sponsored transactions" what="fees paid by Balcon" detail={[`created ${short(RUN.created)}`]} />
      </Shot>
      <Shot name="x402" from={c.beatX402} to={c.beatRegistry}>
        <Component name="x402" what="payments in CCD" detail={[`payment ${RUN.x402Payment}`]} />
      </Shot>
      <Shot name="registry" from={c.beatRegistry} to={c.balcon}>
        <Component name="Agent Registry" what="Verified badge" badge detail={[`agent ${RUN.agent}, badge ${RUN.badge}`, `register ${short(RUN.register)}`, `setAgentWallet ${short(RUN.setAgentWallet)}`]} />
      </Shot>
      <Shot name="balcon" from={c.balcon} to={TOTAL}>
        <Outro />
      </Shot>
      <ChapterBar />
      <Html5Audio src={staticFile(VO_FILE)} />
    </AbsoluteFill>
  );
}
