import { useState } from "react";
import type { WalletStore } from "../wallet/store";
import { useWallet } from "../wallet/useWallet";
import { fetchApi, ok } from "../estate/api";
import { formatCcd } from "../estate/ccd";
import {
  QUESTION_MAX,
  askHeirGuide,
  claimItem,
  handoverPlan,
  paperworkDraft,
  type ClaimResult,
  type EstateRef,
  type HandoverPlan,
  type HeirAnswer,
  type PaperworkDraft,
} from "../estate/flows";
import { handoverToken, saveHandoverToken } from "./handoverToken";
import { COPY, errorText } from "../copy";
import { IdAppPairing } from "../wallet/IdAppPairing";
import { readClaimLink } from "./claimLink";

interface EstateJson {
  status: { kind: string; since?: string };
  lastCheckin: string;
  checkinIntervalMs: string;
  challengePeriodMs: string;
  items: { id: number; kind: string; amountMicroCcd: string; attestation: { heir: string; at: string } | null; released: boolean }[];
}

const STEP_TEXT = COPY.heirSteps;

/** Plain heir screen: the heir pays nothing and signs nothing; they approve one proof in the ID app. */
export function HeirPage({ wallet }: { wallet: WalletStore }) {
  const state = useWallet(wallet);
  const link = readClaimLink(window.location.search);
  const [index, setIndex] = useState(link.estate?.index ?? "");
  const [view, setView] = useState<EstateJson>();
  const [step, setStep] = useState<keyof typeof STEP_TEXT>();
  const [result, setResult] = useState<ClaimResult>();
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
  const estate: EstateRef | undefined = /^\d+$/.test(index) ? { index, subindex: "0" } : undefined;
  const connected = state.status === "connected" && state.kind === "idapp";

  const load = async () => {
    setError("");
    try {
      if (estate) setView(ok<EstateJson>(await fetchApi.get(`/api/estates/${estate.index}/${estate.subindex}`)));
    } catch (e) {
      setError(errorText(e));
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

  const ask = async () => {
    if (!planToken) return;
    setError("");
    setAgentBusy(true);
    try {
      setAnswer(await askHeirGuide(fetchApi, planToken, question));
      setQuestion("");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setAgentBusy(false);
    }
  };

  return (
    <main>
      <h1>{COPY.heirTitle}</h1>
      <p>{COPY.heirIntro}</p>

      <section>
        <label>
          {COPY.heirNumber} <input value={index} onChange={(e) => setIndex(e.target.value.trim())} aria-describedby="claim-number-help" />
        </label>
        <small id="claim-number-help">{COPY.heirNumberHelp}</small>
        <button disabled={!estate} onClick={() => void load()}>
          {COPY.lookUp}
        </button>
      </section>

      {view && (
        <section>
          <p>
            {COPY.status[view.status.kind] ?? view.status.kind}
            {view.status.since ? ` since ${new Date(view.status.since).toLocaleString()}` : ""}.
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
                {i.released ? `(${COPY.handedOver})` : i.attestation ? `(${COPY.claimedBy(i.attestation.heir)})` : null}
                {estate && i.released && handoverToken(localStorage, estate, i.id) && (
                  <button disabled={planLoading} onClick={() => void openPlan(handoverToken(localStorage, estate, i.id)!)}>
                    {COPY.openPlan}
                  </button>
                )}
                {view.status.kind === "Challenge" && !i.attestation && !i.released && (
                  <button disabled={!connected || !!step} onClick={() => void claim(i.id)}>
                    {COPY.claim}
                  </button>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}

      <section>
        {connected ? (
          <p>
            {COPY.idAppConnected} <button onClick={() => void wallet.disconnect()}>{COPY.disconnect}</button>
          </p>
        ) : (
          <button disabled={state.status === "connecting"} onClick={() => void wallet.connect("idapp")}>
            {COPY.connectIdApp}
          </button>
        )}
        {!connected && (state.status === "connecting" && state.pairingLink ? <IdAppPairing wallet={wallet} link={state.pairingLink} /> : <p>{COPY.idAppScan}</p>)}
        {state.status === "error" && <p role="alert">{state.message}</p>}
      </section>

      {step && <p>{STEP_TEXT[step]}</p>}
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
              <li key={n} style={{ whiteSpace: "pre-wrap" }}>
                {s}
              </li>
            ))}
          </ol>
          <h3>{COPY.planLetter}</h3>
          <p>
            <strong>{plan.letter.title}</strong>
          </p>
          <p style={{ whiteSpace: "pre-wrap" }}>{plan.letter.body}</p>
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
                  <p style={{ whiteSpace: "pre-wrap" }}>{draft.body}</p>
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
          <label>
            {COPY.guide.label}
            <textarea value={question} maxLength={QUESTION_MAX} rows={3} onChange={(e) => setQuestion(e.target.value)} />
          </label>
          <p>
            <small>{COPY.guide.left(QUESTION_MAX - question.length)}</small>{" "}
            <button disabled={agentBusy || !question.trim()} onClick={() => void ask()}>
              {agentBusy ? COPY.guide.asking : COPY.guide.ask}
            </button>
          </p>
          {answer && (
            <div aria-live="polite">
              <p style={{ whiteSpace: "pre-wrap" }}>{answer.answer}</p>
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
      {error && <p role="alert">{error}</p>}
    </main>
  );
}
