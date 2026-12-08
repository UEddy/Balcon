import type { ReactNode } from "react";
import { AbsoluteFill, Html5Audio, interpolate, Sequence, staticFile, useCurrentFrame } from "remotion";
import { COPY } from "../../../apps/web/src/copy";
import { useFonts } from "../Fonts";
import { MONO, SERIF } from "../theme";
import { Drawer, Gold, Key, Locked, PhoneShape, Piece } from "./CutPaper";
import { DOC_MASKED, RUN } from "./data";
import { ChapterBar, clamp, ease, Kicker, Kinetic, Mark, Stage, T } from "./parts";
import { typed, type Snap } from "./Screen";
import { Clock, Desktop, Mobile, PhoneShot } from "./Shots";
import { TELEGRAM } from "./telegram";
import { Caption, WalletApproval } from "./Wallet";
import { CUE, FPS, s, TOTAL, VO_FILE } from "./timeline";
import valuablesEmpty from "./screens/owner-valuables-empty.json";
import valuablesFilled from "./screens/owner-valuables-filled.json";
import valuablesConfirm from "./screens/owner-valuables-confirm.json";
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
          <Kinetic text={L.before.title} times={[0, 0.32, 0.48, 0.64, 0.78, 2.0, 2.2, 2.36, 2.5]} />
        </Stage>
      </Shot>
      <Shot name="bank" from={c.bank} to={c.drawer}>
        <Beat text="Which bank?" piece={<Piece rot={-5}><Gold /></Piece>} />
      </Shot>
      <Shot name="drawer" from={c.drawer} to={c.app}>
        <Beat text="Which drawer?" piece={<Piece rot={6}><Drawer /></Piece>} />
      </Shot>
      <Shot name="app" from={c.app} to={c.password}>
        <Beat text="Which app?" piece={<Piece rot={9}><PhoneShape /></Piece>} />
      </Shot>
      <Shot name="password" from={c.password} to={c.savings}>
        <Beat text="Which password?" piece={<Piece rot={-12}><Key /></Piece>} />
      </Shot>
      <Shot name="savings" from={c.savings} to={c.crypto}>
        <Beat text="Savings can sit in a bank for years," size={112} piece={<Piece rot={-5}><Gold /></Piece>} />
      </Shot>
      <Shot name="crypto" from={c.crypto} to={c.gone}>
        <Beat text="and crypto can stay locked in a wallet nobody else can open." size={96} piece={<Piece rot={4}><Locked /></Piece>} />
      </Shot>
      <Shot name="gone" from={c.gone} to={c.starts}>
        <Stage style={{ justifyContent: "center", paddingLeft: 200, paddingBottom: 120 }}>
          <Kinetic text="When we're gone, that knowledge goes with us." size={112} times={[0.08, 0.34, 0.56, 1.4, 1.6, 1.9, 2.2, 2.46]} />
        </Stage>
      </Shot>
    </>
  );
}

function Setup() {
  const c = CUE;
  const name = typing("Demo gold", 0.2, 0.06);
  const note = typing(NOTE, c.note - c.add + 0.35, 0.022);
  const doc = typing(DOC_MASKED, 1.1, 0.1);
  const person = c.person - c.add;
  const sealed = c.note - c.add;
  return (
    <>
      <Shot name="starts" from={c.starts} to={c.add}>
        <Stage>
          <Desktop snap={valuablesEmpty as Snap} url={`${APP}/setup/valuables`} cam={[{ t: 0, s: 1 }, { t: 0.9, s: 1.35, x: 720, y: 300 }]} />
        </Stage>
      </Shot>
      <Shot name="add" from={c.add} to={c.nameHeir}>
        <Stage>
          <AddValuable name={name} note={note} person={person} sealed={sealed} />
        </Stage>
      </Shot>
      <Shot name="nameHeir" from={c.nameHeir} to={c.confirm}>
        <Stage>
          <Typed snap={valuablesFilled as Snap} scroll={560} field="input[autocomplete='off']" text={doc} others={{ textarea: NOTE }} cam={{ x: 705, y: 852 }} />
        </Stage>
      </Shot>
      <Shot name="matchBy" from={c.confirm} to={c.save}>
        <Stage>
          <Desktop snap={valuablesConfirm as Snap} url={`${APP}/setup/valuables`} scroll={[{ t: 0, y: 1000 }]} cam={[{ t: 0, s: 1.3, x: 720, y: 1330 }, { t: 1.1, s: 1.45, x: 720, y: 1330 }]} />
        </Stage>
      </Shot>
      <Shot name="save" from={c.save} to={c.save + 0.6}>
        <Stage>
          <Desktop snap={valuablesConfirm as Snap} url={`${APP}/setup/valuables`} scroll={[{ t: 0, y: 1000 }]} cam={[{ t: 0, s: 1.4, x: 720, y: 1420 }]} taps={[{ t: 0.4, x: 540, y: 1477 }]} />
        </Stage>
      </Shot>
      <Shot name="walletSave" from={c.save + 0.6} to={c.checkIn}>
        <Stage style={{ alignItems: "center", justifyContent: "center", paddingBottom: 90 }}>
          <div style={{ scale: "1.35" }}>
          <WalletApproval
            title="Save valuables"
            rows={[["Contract", `<${RUN.contract},0>`], ["Amount", "0 CCD"], ["Network fee", "Paid by Balcon"]]}
            approveAt={0.75}
            done="Approved"
          />
          </div>
        </Stage>
      </Shot>
    </>
  );
}

/** The add form: the name typed, then the heir, then down to the note, typed and sealed in the browser. */
function AddValuable({ name, note, person, sealed }: { name: (f: number) => string; note: (f: number) => string; person: number; sealed: number }) {
  const f = useCurrentFrame();
  return (
    <Desktop
      snap={valuablesFilled as Snap}
      url={`${APP}/setup/valuables`}
      scroll={[{ t: 0, y: 330 }, { t: person - 0.2, y: 330 }, { t: person + 0.25, y: 520 }, { t: sealed - 0.2, y: 520 }, { t: sealed + 0.25, y: 800 }]}
      cam={[
        { t: 0, s: 1.25, x: 705, y: 568 },
        { t: person - 0.2, s: 1.25, x: 705, y: 568 },
        { t: person + 0.25, s: 1.35, x: 705, y: 760 },
        { t: sealed - 0.2, s: 1.35, x: 705, y: 760 },
        { t: sealed + 0.25, s: 1.25, x: 705, y: 1158 },
      ]}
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
      cam={[{ t: 0, s: 1.25, ...cam }, { t: 2.2, s: 1.5, ...cam }]}
      edit={(d) => {
        for (const [sel, v] of Object.entries(others)) typed(sel, v)(d);
        typed(field, text(f))(d);
      }}
    />
  );
}

function CheckIn() {
  const c = CUE;
  const tap = c.oneTap - c.checkIn + 0.3;
  return (
    <>
      <Shot name="checkIn" from={c.checkIn} to={c.signed - 0.1}>
        <Stage>
          <Mobile snap={phoneCheckin as Snap} cam={[{ t: 0, s: 1 }, { t: 1.2, s: 1.2, y: 700 }]} taps={[{ t: tap, x: 126, y: 801 }]} />
        </Stage>
      </Shot>
      <Shot name="signed" from={c.signed - 0.1} to={c.reminder}>
        <Stage>
          <Mobile snap={phoneCheckedIn as Snap} cam={[{ t: 0, s: 1.35, y: 170 }, { t: 1.4, s: 1.35, y: 170 }, { t: 3.2, s: 1.05, y: 420 }]} />
        </Stage>
      </Shot>
      <Shot name="reminder" from={c.reminder} to={c.stop}>
        <Stage>
          <div style={{ position: "absolute", inset: 0, translate: "300px 0" }}>
            <PhoneShot src={TELEGRAM.ownerReminder} missing="owner reminder" />
          </div>
          <Caption at={0.3} label="Telegram" style={{ left: 200, top: 380 }}>
            A reminder before each deadline
          </Caption>
        </Stage>
      </Shot>
    </>
  );
}

/** A clock on the left, the owner's check-in panel on the right. */
function ClockShot({ clock, snap, cam = { x: 720, y: 260 } }: { clock: ReactNode; snap: Snap; cam?: { x: number; y: number } }) {
  return (
    <Stage>
      <div style={{ position: "absolute", left: 130, top: 330 }}>{clock}</div>
      <div style={{ position: "absolute", top: 0, bottom: 0, left: 400, right: 0 }}>
        <Desktop snap={snap} url={`${APP}/checkin`} k={0.66} cam={[{ t: 0, s: 1.12, ...cam }]} />
      </div>
    </Stage>
  );
}

function Stops() {
  const c = CUE;
  const zero = c.opens - c.stop - 0.15;
  return (
    <>
      <Shot name="stop" from={c.stop} to={c.opens}>
        <ClockPanel zero={zero} />
      </Shot>
      <Shot name="opens" from={c.opens} to={c.tellsHeir}>
        <ClockShot clock={<Clock from={RUN.deadline} to={RUN.claimsOpened} start={0} end={0.8} size={96} label="Claims opened by Balcon" />} snap={clockOpen as Snap} />
      </Shot>
      <Shot name="tellsHeir" from={c.tellsHeir} to={c.nothingMoves}>
        <Stage>
          <div style={{ position: "absolute", inset: 0, translate: "300px 0" }}>
            <PhoneShot src={TELEGRAM.heirLeftToYou} missing="heir, something was left to you" />
          </div>
          <Caption at={0.3} label="Telegram" style={{ left: 200, top: 380 }}>
            The heir hears from Balcon
          </Caption>
        </Stage>
      </Shot>
    </>
  );
}

/** The owner's check-in panel: "less than a minute left", then overdue as the clock passes the deadline. */
function ClockPanel({ zero }: { zero: number }) {
  const f = useCurrentFrame();
  const after = f >= zero * FPS;
  return (
    <ClockShot
      key={after ? "b" : "a"}
      clock={<Clock from="10:59:45" to={RUN.deadline} start={0} end={zero} size={96} label="Check-in deadline" />}
      snap={(after ? clockOverdue : clockUrgent) as Snap}
    />
  );
}

function Waiting() {
  const c = CUE;
  return (
    <>
      <Shot name="nothingMoves" from={c.nothingMoves} to={c.comeBack}>
        <Stage>
          <Desktop snap={heirOpen as Snap} url={HEIR} scroll={[{ t: 0, y: 520 }]} cam={[{ t: 0, s: 1.25, x: 560, y: 780 }, { t: 2.4, s: 1.5, x: 560, y: 780 }]} />
        </Stage>
      </Shot>
      <Shot name="comeBack" from={c.comeBack} to={c.proof}>
        <Stage>
          <div style={{ position: "absolute", inset: 0, translate: "-420px 0" }}>
            <PhoneShot src={TELEGRAM.ownerClaimsOpen} missing="owner, claims are open" />
          </div>
          <div style={{ position: "absolute", left: 1010, top: 330 }}>
            <Clock from={RUN.claimsOpened} to={RUN.ownerCheckedIn} start={0.4} end={1.8} size={96} label="The owner checks in" />
          </div>
          <Caption at={2.1} label="Owner wins" style={{ left: 1010, top: 560 }}>
            The claim is cancelled
          </Caption>
        </Stage>
      </Shot>
    </>
  );
}

function Proof() {
  const c = CUE;
  const matched = c.compares + 1.9;
  return (
    <>
      <Shot name="proof" from={c.proof} to={c.approves}>
        <Stage>
          <Desktop snap={heirPair as Snap} url={HEIR} scroll={[{ t: 0, y: 700 }]} cam={[{ t: 0, s: 1.15, x: 520, y: 1150 }, { t: 2.2, s: 1.4, x: 420, y: 1150 }]} />
        </Stage>
      </Shot>
      <Shot name="approves" from={c.approves} to={c.compares}>
        <Stage>
          <Desktop snap={heirWaiting as Snap} url={HEIR} scroll={[{ t: 0, y: 760 }]} cam={[{ t: 0, s: 1.3, x: 520, y: 1105 }, { t: 2.2, s: 1.45, x: 520, y: 1105 }]} />
        </Stage>
      </Shot>
      <Shot name="compares" from={c.compares} to={matched}>
        <Stage>
          <Desktop snap={heirWaiting as Snap} url={HEIR} cam={[{ t: 0, s: 1.35, x: 520, y: 262 }, { t: 1.8, s: 1.5, x: 520, y: 262 }]} />
        </Stage>
      </Shot>
      <Shot name="matched" from={matched} to={c.differs}>
        <Stage>
          <Desktop snap={heirClaimed as Snap} url={HEIR} scroll={[{ t: 0, y: 760 }]} cam={[{ t: 0, s: 1.4, x: 600, y: 1110 }]} />
        </Stage>
      </Shot>
      <Shot name="differs" from={c.differs} to={c.waitEnds}>
        <Stage>
          <Desktop snap={heirNoMatch as Snap} url={HEIR} scroll={[{ t: 0, y: 760 }]} cam={[{ t: 0, s: 1.3, x: 520, y: 1142 }, { t: 2.4, s: 1.6, x: 520, y: 1142 }]} />
        </Stage>
      </Shot>
    </>
  );
}

function Handover() {
  const c = CUE;
  const note = c.planNote - c.plan;
  const steps = c.planSteps - c.plan;
  return (
    <>
      <Shot name="waitEnds" from={c.waitEnds} to={c.release}>
        <Stage style={{ justifyContent: "center", paddingLeft: 200, paddingBottom: 120 }}>
          <Clock from="11:07:05" to={RUN.waitingEnds} start={0.1} end={1.2} size={150} label="Waiting period ends" />
        </Stage>
      </Shot>
      <Shot name="release" from={c.release} to={c.plan}>
        <Stage>
          <Desktop snap={heirReleased as Snap} url={HEIR} scroll={[{ t: 0, y: 520 }]} cam={[{ t: 0, s: 1.25, x: 560, y: 780 }, { t: 2.2, s: 1.5, x: 560, y: 780 }]} taps={[{ t: c.plan - c.release - 0.45, x: 660, y: 816 }]} />
        </Stage>
      </Shot>
      <Shot name="plan" from={c.plan} to={c.records}>
        <Stage>
          <Desktop
            snap={heirPlan as Snap}
            url={HEIR}
            scroll={[{ t: 0, y: 1080 }]}
            cam={[
              { t: 0, s: 1.2, x: 600, y: 1300 },
              { t: note - 0.5, s: 1.2, x: 600, y: 1300 },
              { t: note, s: 1.55, x: 520, y: 1232 },
              { t: steps + 0.1, s: 1.5, x: 520, y: 1300 },
              { t: steps + 2.2, s: 1.5, x: 520, y: 1300 },
              { t: steps + 3.4, s: 1.3, x: 560, y: 1440 },
            ]}
          />
        </Stage>
      </Shot>
    </>
  );
}

function Tick() {
  return (
    <svg width={34} height={34} viewBox="0 0 24 24">
      <circle cx="12" cy="12" r="11" fill={T.brass} />
      <path d="m7 12.4 3.2 3.2L17 8.8" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Each step leaves a record on testnet: the steps, each ticked, the claim and the release lit up as the voice names them. */
function Records() {
  const f = useCurrentFrame();
  const lit = interpolate(f, [s(CUE.claimRelease - CUE.records), s(CUE.claimRelease - CUE.records) + 10], [0, 1], { ...clamp, easing: ease });
  const look = interpolate(f, [s(CUE.lookUp - CUE.records) - 3, s(CUE.lookUp - CUE.records) + 9], [0, 1], { ...clamp, easing: ease });
  const rows: [string, string, string, boolean][] = [
    ["10:54:55", "Setup and first year paid with x402", "7be032b89dbc24694f64b842a87753c1cae9a6840d9afd490a634123df411cbd", false],
    ["10:57:33", "Valuables saved", "722c172adcdb1003ffe9987ccdfe94453b6b2486e40e0472c80e43cd91ac49d0", false],
    ["11:00:45", "Claims opened by Balcon's agent", "e469fed7bfa57ba88fb87c19fccbb942dc83f8ee5fb7ecd2b7373f45d219edb2", false],
    ["11:01:21", "The owner checked in: claim cancelled", "7041013318b43ac474657af05125e61281c9b41817eaa83338926b6cbade682b", false],
    ["11:04:57", "A wrong document number: refused", "74808d2dc0312078d843aab815f7e6b974ed9d46e5c5ac28b7fa5510160e92fe", false],
    ["11:05:15", "The heir's proof, checked and recorded", "2096cadaa74a9e31a524746f4ee175aec4b1debf4cbdd14b99bb6003e9855bff", false],
    ["11:05:21", "Claim", "cf03a54a66962148ea38660ab6f71b1427e8f51551c7421b8b3558ab9f9add5e", true],
    ["11:07:43", "Release: 10 CCD to the heir", "1fe381ce610e98b67957af0dbb9da4ddb466678b29923f180a02a7e4dae84b08", true],
    ["11:08", "Handover plan logged", "056ae65eea7123abd789324b87603912dc1711f839e5f98600025a4c030b58de", false],
  ];
  return (
    <Stage>
      <div style={{ position: "absolute", left: 120, top: 110 }}>
        <Kicker>Concordium testnet, contract &lt;13329,0&gt;</Kicker>
        <div style={{ fontFamily: SERIF, fontSize: 84, marginTop: 10 }}>Each step leaves a record</div>
      </div>
      <div style={{ position: "absolute", left: 120, top: 300, width: 1680 }}>
        {rows.map(([time, k, hash, named], i) => {
          const p = interpolate(f, [6 + i * 4, 16 + i * 4], [0, 1], { ...clamp, easing: ease });
          const on = named ? lit : 0;
          return (
            <div key={k} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "11px 20px", borderBottom: `1px solid ${T.line}`, opacity: p, translate: `${(1 - p) * 30}px 0`, background: `rgba(176,141,87,${0.14 * on})` }}>
              <span style={{ display: "flex", alignItems: "baseline", gap: 32 }}>
                <span style={{ fontFamily: MONO, fontSize: 22, color: T.muted, width: 110 }}>{time}</span>
                <span style={{ fontSize: 30, color: T.ink }}>{k}</span>
              </span>
              <span style={{ display: "flex", alignItems: "center", gap: 14, fontFamily: MONO, fontSize: 16.5, color: T.brassDeep }}>
                {hash} <Tick />
              </span>
            </div>
          );
        })}
      </div>
      <div style={{ position: "absolute", left: 140, top: 892, display: "flex", alignItems: "baseline", gap: 28, opacity: look, translate: `0 ${(1 - look) * 20}px` }}>
        <Kicker>Anyone can look them up</Kicker>
        <span style={{ fontFamily: MONO, fontSize: 40, color: T.ink }}>testnet.ccdscan.io</span>
      </div>
    </Stage>
  );
}

/** The four Concordium pieces, one quick beat each: the name on its cue, what it does as the voice says it. */
function Component({ name, what, whatAt, detail, badgeAt }: { name: string; what: string; whatAt: number; detail?: string; badgeAt?: number }) {
  const f = useCurrentFrame();
  const p = interpolate(f, [0, 10], [0, 1], { ...clamp, easing: ease });
  const q = interpolate(f, [s(whatAt) - 3, s(whatAt) + 9], [0, 1], { ...clamp, easing: ease });
  const b = badgeAt === undefined ? 0 : interpolate(f, [s(badgeAt) - 3, s(badgeAt) + 9], [0, 1], { ...clamp, easing: ease });
  return (
    <Stage>
      <div style={{ position: "absolute", left: 200, top: 250 }}>
        <div style={{ opacity: p, translate: `0 ${(1 - p) * 30}px` }}>
          <Kicker>Built on Concordium</Kicker>
          <div style={{ fontFamily: SERIF, fontSize: 150, lineHeight: 1, letterSpacing: "-0.015em", marginTop: 18 }}>{name}</div>
        </div>
        <div style={{ opacity: q, translate: `0 ${(1 - q) * 24}px` }}>
          <div style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 64, color: T.brassDeep, margin: "16px 0 30px" }}>{what}</div>
          {detail && <div style={{ fontFamily: MONO, fontSize: 32, color: T.muted }}>{detail}</div>}
        </div>
        {badgeAt !== undefined && (
          <div style={{ opacity: b, scale: `${0.9 + 0.1 * b}`, transformOrigin: "left center", display: "inline-flex", alignItems: "center", gap: 12, border: `2px solid ${T.brass}`, borderRadius: 999, padding: "10px 24px 10px 16px", fontSize: 34, color: T.brassDeep, marginTop: 30 }}>
            <Tick />
            Verified
          </div>
        )}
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
 * The Balcon promo, timed word by word to its voiceover: 1920 by 1080, light
 * only. The app scenes are the real web app's screens (see Screen.tsx), with
 * the data of testnet run 2; wallet approvals are drawn in Balcon's style; the chapter bar runs along the bottom.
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
      <Shot name="records" from={c.records} to={c.beatId}>
        <Records />
      </Shot>
      <Shot name="concordiumId" from={c.beatId} to={c.beatSponsored}>
        <Component name="Concordium ID" what="A zero-knowledge proof" whatAt={c.idProof - c.beatId} detail={`Balcon sees only the document number ${DOC_MASKED}`} />
      </Shot>
      <Shot name="sponsored" from={c.beatSponsored} to={c.beatX402}>
        <Component name="Sponsored transactions" what="Balcon pays the network fees" whatAt={c.fees - c.beatSponsored} detail="No CCD needed to check in" />
      </Shot>
      <Shot name="x402" from={c.beatX402} to={c.beatRegistry}>
        <Component name="x402" what="Setup and yearly fee, paid in CCD" whatAt={c.x402Fee - c.beatX402} detail="One transfer" />
        <div style={{ position: "absolute", right: 150, top: 230 }}>
          <Sequence from={s(c.x402Fee - c.beatX402 + 0.4)} layout="none">
            <WalletApproval
              width={600}
              title="Send CCD"
              rows={[["To", "Balcon's executor"], ["Amount", "1,500 CCD"], ["Memo", "balcon-passkey:…"], ["For", "Setup and first year"]]}
              approveAt={2.2}
              done="Paid"
              after={["Transaction", "7be032b89dbc24694f64b842a87753c1cae9a6840d9afd490a634123df411cbd"]}
            />
          </Sequence>
        </div>
      </Shot>
      <Shot name="registry" from={c.beatRegistry} to={c.balcon}>
        <Component name="Agent Registry" what="Balcon's agent, listed" whatAt={c.listed - c.beatRegistry} detail={`Agent ${RUN.agent}`} badgeAt={c.verified - c.beatRegistry} />
      </Shot>
      <Shot name="balcon" from={c.balcon} to={TOTAL}>
        <Outro />
      </Shot>
      <ChapterBar />
      <Html5Audio src={staticFile(VO_FILE)} />
    </AbsoluteFill>
  );
}
