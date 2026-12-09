import { useEffect, useState } from "react";
import type { WalletStore } from "../wallet/store";
import { useWallet } from "../wallet/useWallet";
import { fetchApi, ok } from "../estate/api";
import { formatCcd } from "../estate/ccd";
import {
  QUESTION_MAX,
  askHeirGuide,
  claimItem,
  reopenItem,
  declineItem,
  readyCheck,
  lookupWithId,
  handoverPlan,
  paperworkDraft,
  type ClaimResult,
  type DeclineResult,
  type EstateRef,
  type HandoverPlan,
  type HeirAnswer,
  type LookupMatch,
  type PaperworkDraft,
} from "../estate/flows";
import { handoverToken, saveHandoverToken } from "./handoverToken";
import { COPY, errorText } from "../copy";
import { IdAppPairing } from "../wallet/IdAppPairing";
import { readClaimLink } from "./claimLink";
import { SectionNav } from "../ui/SectionNav";
import { InstallHint } from "../ui/InstallHint";

interface EstateJson {
  status: { kind: string; since?: string };
  lastCheckin: string;
  checkinIntervalMs: string;
  challengePeriodMs: string;
  items: { id: number; kind: string; amountMicroCcd: string; attestation: { heir: string; at: string } | null; released: boolean; declined?: boolean }[];
}

const STEP_TEXT = COPY.heirSteps;
const DC = COPY.decline;
const RD = COPY.ready;
const LK = COPY.heirLookup;

/** Plain heir screen: the heir pays nothing and signs nothing; they approve one proof in the ID app. */
export function HeirPage({ wallet }: { wallet: WalletStore }) {
  const state = useWallet(wallet);
  const link = readClaimLink(window.location.search);
  const [index, setIndex] = useState(link.estate?.index ?? "");
  const [view, setView] = useState<EstateJson>();
  const [step, setStep] = useState<keyof typeof STEP_TEXT>();
  const [result, setResult] = useState<ClaimResult>();
  const [declined, setDeclined] = useState<DeclineResult>();
  // The valuable the heir is asked to confirm declining; a link with d=1 asks for its item.
  const [confirmDecline, setConfirmDecline] = useState<number>();
  const [plan, setPlan] = useState<HandoverPlan>();
  const [planLoading, setPlanLoading] = useState(false);
  const [planToken, setPlanToken] = useState<string>();
  const [draft, setDraft] = useState<PaperworkDraft>();
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<HeirAnswer>();
  const [agentBusy, setAgentBusy] = useState(false);
  const [opening, setOpening] = useState(false);
  const [openTx, setOpenTx] = useState<string>();
  const [error, setError] = useState("");
  const [ready, setReady] = useState<{ itemId: number; account: string }>();
  // "No number? Check with your ID": wanted once the heir asks, run once the ID app is connected.
  const [lookupWanted, setLookupWanted] = useState(false);
  const [lookup, setLookup] = useState<{ found: true; matches: LookupMatch[] } | { found: false }>();
  const estate: EstateRef | undefined = /^\d+$/.test(index) ? { index, subindex: "0" } : undefined;
  // Either answers the same V1 proof request: the ID app, or the Concordium Wallet, whose answer carries an account credential.
  const connected = state.status === "connected" && (state.kind === "idapp" || state.kind === "cwallet");

  const runLookup = async () => {
    setError("");
    setLookup(undefined);
    try {
      setLookup(await lookupWithId(fetchApi, { connectionId: () => wallet.connectionId(), requestPresentationV1: (r) => wallet.requestPresentationV1(r) }, setStep));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setStep(undefined);
      setLookupWanted(false);
    }
  };

  useEffect(() => {
    if (lookupWanted && connected && !step) void runLookup();
    // Starts only when the heir asked and the ID app has just connected.
  }, [lookupWanted, connected]);

  const openMatch = async (m: LookupMatch) => {
    setIndex(m.estate.index);
    setError("");
    try {
      setView(ok<EstateJson>(await fetchApi.get(`/api/estates/${m.estate.index}/${m.estate.subindex}`)));
    } catch (e) {
      setError(errorText(e));
    }
  };

  const load = async () => {
    setError("");
    if (!estate) {
      setError(COPY.heirNumberInvalid);
      return;
    }
    try {
      if (estate) setView(ok<EstateJson>(await fetchApi.get(`/api/estates/${estate.index}/${estate.subindex}`)));
    } catch (e) {
      setError(errorText(e));
    }
  };

  // A link opens straight to its valuables; with d=1 it also asks whether to decline that one.
  useEffect(() => {
    if (!link.estate) return;
    void load();
    if (link.decline && link.itemId !== undefined) setConfirmDecline(link.itemId);
  }, []);

  const decline = async (itemId: number) => {
    if (!estate) return;
    setError("");
    setResult(undefined);
    setDeclined(undefined);
    try {
      setDeclined(await declineItem(fetchApi, { connectionId: () => wallet.connectionId(), requestPresentationV1: (r) => wallet.requestPresentationV1(r) }, estate, itemId, setStep));
      setConfirmDecline(undefined);
      await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setStep(undefined);
    }
  };

  const checkReady = async (itemId: number) => {
    if (!estate) return;
    setError("");
    setReady(undefined);
    try {
      const r = await readyCheck(fetchApi, { connectionId: () => wallet.connectionId(), requestPresentationV1: (r) => wallet.requestPresentationV1(r) }, estate, itemId, setStep);
      setReady({ itemId, account: r.account });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setStep(undefined);
    }
  };

  const claim = async (itemId: number) => {
    if (!estate) return;
    setError("");
    setResult(undefined);
    try {
      const r = await claimItem(fetchApi, { connectionId: () => wallet.connectionId(), requestPresentationV1: (r) => wallet.requestPresentationV1(r) }, estate, itemId, setStep);
      if (r.accessToken) saveHandoverToken(localStorage, estate, itemId, r.accessToken);
      setResult(r);
      await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setStep(undefined);
    }
  };

  const reopen = async (itemId: number, released: boolean) => {
    if (!estate) return;
    setError("");
    try {
      const r = await reopenItem(fetchApi, { connectionId: () => wallet.connectionId(), requestPresentationV1: (r) => wallet.requestPresentationV1(r) }, estate, itemId, setStep);
      saveHandoverToken(localStorage, estate, itemId, r.accessToken);
      setStep(undefined);
      if (released) await openPlan(r.accessToken);
      else await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setStep(undefined);
    }
  };

  const openClaims = async () => {
    if (!estate) return;
    setError("");
    setOpening(true);
    try {
      const r = ok<{ opened: boolean; tx?: string }>(await fetchApi.post(`/api/estates/${estate.index}/${estate.subindex}/open-claims`, {}));
      if (r.tx) setOpenTx(r.tx);
      await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setOpening(false);
    }
  };

  const openPlan = async (token: string) => {
    setError("");
    setPlan(undefined);
    setDraft(undefined);
    setAnswer(undefined);
    setPlanToken(token);
    setPlanLoading(true);
    try {
      setPlan(await handoverPlan(fetchApi, token));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setPlanLoading(false);
    }
  };

  const openDraft = async (document: PaperworkDraft["document"]) => {
    if (!planToken) return;
    setError("");
    setAgentBusy(true);
    try {
      setDraft(await paperworkDraft(fetchApi, planToken, document));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setAgentBusy(false);
    }
  };

  const ask = async (asked: string = question) => {
    if (!planToken) return;
    setError("");
    setAgentBusy(true);
    try {
      setAnswer(await askHeirGuide(fetchApi, planToken, asked));
      if (asked === question) setQuestion("");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setAgentBusy(false);
    }
  };

  const HN = COPY.heirNav;
  return (
    <div className="heir-shell">
      <SectionNav
        tabsOnly
        label={HN.label}
        items={[
          { id: "find", label: HN.find, icon: "find" },
          { id: "prove", label: HN.prove, icon: "prove" },
          { id: "receive", label: HN.receive, icon: "receive" },
        ]}
      />
      <main>
        <h1>{COPY.heirTitle}</h1>
        <p>{COPY.heirIntro}</p>

        <section id="find" className="step" aria-labelledby="step-find">
          <h2 id="step-find" className="step-title">
            <span className="step-num" aria-hidden="true">1</span>
            {COPY.heirFlow.find}
          </h2>
          <form
            className="inline-field"
            onSubmit={(e) => {
              e.preventDefault();
              void load();
            }}
          >
            <label htmlFor="claim-number">{COPY.heirNumber}</label>
            <input id="claim-number" inputMode="numeric" autoComplete="off" value={index} onChange={(e) => setIndex(e.target.value.trim())} aria-describedby="claim-number-help" />
            <small id="claim-number-help">{COPY.heirNumberHelp}</small>
            <button type="submit">{COPY.lookUp}</button>
          </form>
          <p className="or" aria-hidden="true">
            <span>{LK.or}</span>
          </p>
          <div className="lookup">
            <p>{LK.intro}</p>
            <button
              className="secondary"
              disabled={!!step}
              onClick={() => {
                if (connected) void runLookup();
                else {
                  // The heir chooses the ID app or the Concordium Wallet in step 2; the lookup runs once connected.
                  setLookupWanted(true);
                }
              }}
            >
              {LK.button}
            </button>
            {lookup && (
              <div aria-live="polite">
                {!lookup.found ? (
                  <p>{LK.nothing}</p>
                ) : (
                  <>
                    <p>{LK.found}</p>
                    <ul>
                      {lookup.matches.map((m) => (
                        <li key={`${m.estate.index}-${m.itemId}`}>
                          {LK.item(m.estate.index, m.itemId)}: {LK.state[m.state]}{" "}
                          <button className="secondary" onClick={() => void openMatch(m)}>
                            {LK.open}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            )}
          </div>
        </section>

        {view && (
          <section aria-live="polite">
            <p>
              {COPY.status[view.status.kind] ?? view.status.kind}
              {view.status.since ? COPY.heirFlow.since(new Date(view.status.since).toLocaleString()) : ""}.
            </p>
            {view.status.kind === "Active" &&
              (Date.now() > new Date(view.lastCheckin).getTime() + Number(view.checkinIntervalMs) ? (
                <p>
                  {COPY.checkInMissed}{" "}
                  <button disabled={opening} onClick={() => void openClaims()}>
                    {COPY.openClaims}
                  </button>
                </p>
              ) : (
                <p>{COPY.claimsNotOpen}</p>
              ))}
            {openTx && (
              <p>
                {COPY.claimsOpened} <code>{openTx}</code>
              </p>
            )}
            <ol>
              {view.items.map((i, n) => (
                <li key={i.id}>
                  {COPY.valuableOf(n + 1, view.items.length)}: {i.kind === "Ccd" ? formatCcd(i.amountMicroCcd) : COPY.heldElsewhere}{" "}
                  {i.released ? `(${COPY.handedOver})` : i.attestation ? `(${COPY.claimedBy(i.attestation.heir)})` : i.declined ? `(${DC.declined})` : null}{" "}
                  {estate && i.released && handoverToken(localStorage, estate, i.id) && (
                    <button disabled={planLoading} onClick={() => void openPlan(handoverToken(localStorage, estate, i.id)!)}>
                      {COPY.openPlan}
                    </button>
                  )}
                  {estate && i.attestation && !handoverToken(localStorage, estate, i.id) && (
                    <div className="ready-check">
                      <button disabled={!connected || !!step || planLoading} onClick={() => void reopen(i.id, i.released)}>
                        {COPY.reopen.button}
                      </button>
                      <p className="muted">{COPY.reopen.help}</p>
                    </div>
                  )}
                  {view.status.kind === "Active" && link.itemId === i.id && !i.attestation && !i.released && !i.declined && (
                    <div className="ready-check">
                      {ready?.itemId === i.id ? (
                        <p>{RD.ok(ready.account)}</p>
                      ) : (
                        <>
                          <button disabled={!connected || !!step} onClick={() => void checkReady(i.id)}>
                            {RD.button}
                          </button>
                          <p className="muted">{RD.help}</p>
                        </>
                      )}
                    </div>
                  )}
                  {view.status.kind === "Challenge" && !i.attestation && !i.released && (
                    <button disabled={!connected || !!step} onClick={() => void claim(i.id)}>
                      {COPY.claim}
                    </button>
                  )}
                  {view.status.kind === "Challenge" && !i.attestation && !i.released && !i.declined && confirmDecline !== i.id && (
                    <button className="secondary" disabled={!!step} onClick={() => setConfirmDecline(i.id)}>
                      {DC.button}
                    </button>
                  )}
                  {confirmDecline === i.id && !i.declined && !i.attestation && !i.released && (
                    <div role="group" aria-label={DC.confirmTitle} className="decline-confirm">
                      <p>
                        <strong>{DC.confirmTitle}</strong>
                      </p>
                      <p>{DC.confirm}</p>
                      {!connected && <p>{DC.connectFirst}</p>}
                      <button disabled={!connected || !!step} onClick={() => void decline(i.id)}>
                        {DC.yes}
                      </button>{" "}
                      <button className="secondary" disabled={!!step} onClick={() => setConfirmDecline(undefined)}>
                        {DC.no}
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ol>
          </section>
        )}

        <details className="first-time" open={!connected}>
          <summary>{COPY.firstTime.title}</summary>
          <p>{COPY.firstTime.lead}</p>
          <p className="muted">{COPY.firstTime.need}</p>
          <ol>
            {COPY.firstTime.steps.map((st) => (
              <li key={st.text}>
                {st.text}{" "}
                {"link" in st && st.link && (
                  <a href={st.link} target="_blank" rel="noreferrer">
                    {st.linkText}
                  </a>
                )}
              </li>
            ))}
          </ol>
          <h3>{COPY.firstTime.afterTitle}</h3>
          <ol>
            {COPY.firstTime.after.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ol>
          <p className="muted">{COPY.firstTime.safety}</p>
        </details>

        <section id="prove" className={view || lookupWanted ? "step unlocked" : "step locked"} aria-labelledby="step-prove" aria-disabled={!view && !lookupWanted}>
          <h2 id="step-prove" className="step-title">
            <span className="step-num" aria-hidden="true">
              2
            </span>
            {COPY.heirFlow.prove}
          </h2>
          {!view && !lookupWanted ? (
            <p className="locked-note">
              <LockIcon /> {COPY.heirFlow.locked}
            </p>
          ) : (
            <>
              {connected ? (
                <p>
                  {state.kind === "cwallet" ? COPY.walletConnected : COPY.idAppConnected}{" "}
                  <button className="secondary" onClick={() => void wallet.disconnect()}>
                    {COPY.disconnect}
                  </button>
                </p>
              ) : (
                <p>
                  <button disabled={state.status === "connecting"} onClick={() => void wallet.connect("cwallet")}>
                    {COPY.proveWithWallet}
                  </button>{" "}
                  <button className="secondary" disabled={state.status === "connecting"} onClick={() => void wallet.connect("idapp")}>
                    {COPY.connectIdApp}
                  </button>
                </p>
              )}
              {!connected &&
                (state.status === "connecting" && state.pairingLink ? (
                  state.kind === "cwallet" ? (
                    <IdAppPairing wallet={wallet} link={state.pairingLink} texts={{ alt: COPY.cwallet.qrAlt, scan: COPY.cwallet.scan, open: COPY.cwallet.open }} />
                  ) : (
                    <IdAppPairing wallet={wallet} link={state.pairingLink} />
                  )
                ) : (
                  <>
                    <p>{COPY.walletHint}</p>
                    <p>
                      <small>{COPY.idAppNote}</small>
                    </p>
                  </>
                ))}
              {state.status === "error" && <p role="alert">{state.message}</p>}
            </>
          )}
        </section>

        <div id="receive" className="receive">
          {!step && !result && !declined && !plan && <p className="receive-empty">{HN.receiveEmpty}</p>}
          {step && <p>{confirmDecline !== undefined && step !== "looking" ? DC.steps[step] : STEP_TEXT[step]}</p>}
          {declined && (
            <section>
              <h2>{DC.done}</h2>
              <p>{DC.goesTo[declined.fallback]}</p>
              <p>
                {DC.record} <code>{declined.requestAnchorTx}</code>, {DC.check} <code>{declined.auditAnchorTx}</code>, {DC.declineTx} <code>{declined.declineTx}</code>
                {declined.attestTx && (
                  <>
                    , {DC.attest} <code>{declined.attestTx}</code>
                  </>
                )}
              </p>
            </section>
          )}
          {result && (
            <section>
              <h2>{COPY.claimDone}</h2>
              <p>
                {COPY.payoutAccount} <code>{result.heir}</code>
              </p>
              <p>
                {COPY.heirRecord.label} {COPY.heirRecord.request} <code>{result.requestAnchorTx}</code>, {COPY.heirRecord.check} <code>{result.auditAnchorTx}</code>, {COPY.heirRecord.claim}{" "}
                <code>{result.attestTx}</code>
              </p>
              <p>{COPY.releaseAfterWait}</p>
              {result.accessToken && <p>{COPY.keepThisBrowser}</p>}
            </section>
          )}
          {plan && (
            <section>
              <h2>{COPY.planTitle(plan.valuable)}</h2>
              <ol>
                {plan.steps.map((s, n) => (
                  <li key={n} className="drafted">
                    {s}
                  </li>
                ))}
              </ol>
              <h3>{COPY.planLetter}</h3>
              <p>
                <strong>{plan.letter.title}</strong>
              </p>
              <p className="drafted">{plan.letter.body}</p>
              <p>{COPY.planCheck}</p>
              <p>
                <small>{plan.wording === "model" && plan.model ? COPY.planWordingModel(plan.model) : COPY.planWordingTemplate}</small>
              </p>
              {plan.actionLogTx && (
                <p>
                  <small>
                    {COPY.planLogged} <code>{plan.actionLogTx}</code>
                  </small>
                </p>
              )}
              {plan.documents.length > 0 && (
                <>
                  <h3>{COPY.paperwork.title}</h3>
                  <p>{COPY.paperwork.intro}</p>
                  <p>
                    {plan.documents.map((d) => (
                      <button key={d} disabled={agentBusy} onClick={() => void openDraft(d)}>
                        {COPY.paperwork.documents[d]}
                      </button>
                    ))}
                  </p>
                  {draft && (
                    <>
                      <p>
                        <strong>{draft.title}</strong>
                      </p>
                      <p className="drafted">{draft.body}</p>
                      <p>{COPY.planCheck}</p>
                      <p>
                        <small>
                          {draft.wording === "model" && draft.model ? COPY.paperwork.wordingModel(draft.model) : COPY.paperwork.wordingTemplate} {COPY.paperwork.logged}{" "}
                          <code>{draft.logHead}</code>
                        </small>
                      </p>
                    </>
                  )}
                </>
              )}
              <h3>{COPY.guide.title}</h3>
              <p>{COPY.guide.intro}</p>
              <p className="suggested-title">{COPY.guide.suggestedTitle}</p>
              <div className="chips">
                {[...COPY.guide.suggested.all, ...(plan.kind ? COPY.guide.suggested[plan.kind] : [])].map((q) => (
                  <button key={q} className="chip" disabled={agentBusy} onClick={() => void ask(q)}>
                    {q}
                  </button>
                ))}
              </div>
              <label>
                {COPY.guide.label}
                <textarea value={question} maxLength={QUESTION_MAX} rows={3} onChange={(e) => setQuestion(e.target.value)} />
              </label>
              <p>
                <small>{COPY.guide.left(QUESTION_MAX - question.length)}</small>{" "}
                <button disabled={agentBusy || !question.trim()} onClick={() => void ask(question)}>
                  {agentBusy ? COPY.guide.asking : COPY.guide.ask}
                </button>
              </p>
              {answer && (
                <div aria-live="polite">
                  <p className="drafted">{answer.answer}</p>
                  <p>
                    <small>
                      {COPY.guide.sent} "{answer.questionSent}". {answer.redacted ? COPY.guide.redacted : ""}
                    </small>
                  </p>
                  <p>
                    <small>
                      {answer.wording === "model" && answer.model ? COPY.guide.wordingModel(answer.model) : COPY.guide.wordingTemplate} {COPY.guide.answerHash}{" "}
                      <code>{answer.answerHash}</code>
                    </small>
                  </p>
                </div>
              )}
            </section>
          )}
        </div>
        {error && <p role="alert">{error}</p>}
        <InstallHint />
      </main>
    </div>
  );
}

function LockIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <rect x="3" y="7" width="10" height="7" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" fill="none" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}
