import { useState } from "react";
import type { WalletStore } from "../wallet/store";
import { useWallet } from "../wallet/useWallet";
import { fetchApi, ok } from "../estate/api";
import { formatCcd } from "../estate/ccd";
import { claimItem, type EstateRef } from "../estate/flows";
import { COPY, errorText } from "../copy";

interface EstateJson {
  status: { kind: string; since?: string };
  challengePeriodMs: string;
  items: { id: number; kind: string; amountMicroCcd: string; attestation: { heir: string; at: string } | null; released: boolean }[];
}

const STEP_TEXT = COPY.heirSteps;

/** Parses a claim link such as /heir?estate=7001&item=0 (URL keeps the technical names). */
export function readClaimLink(search: string): { estate?: EstateRef; itemId?: number } {
  const q = new URLSearchParams(search);
  const index = q.get("estate");
  const item = q.get("item");
  return {
    ...(index && /^\d+$/.test(index) ? { estate: { index, subindex: "0" } } : {}),
    ...(item && /^\d+$/.test(item) ? { itemId: Number(item) } : {}),
  };
}

/** Plain heir screen: the heir pays nothing and signs nothing; they approve one proof in the ID app. */
export function HeirPage({ wallet }: { wallet: WalletStore }) {
  const state = useWallet(wallet);
  const link = readClaimLink(window.location.search);
  const [index, setIndex] = useState(link.estate?.index ?? "");
  const [view, setView] = useState<EstateJson>();
  const [step, setStep] = useState<keyof typeof STEP_TEXT>();
  const [result, setResult] = useState<{ heir: string; attestTx: string; requestAnchorTx: string; auditAnchorTx: string }>();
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
      setResult(await claimItem(fetchApi, { connectionId: () => wallet.connectionId(), requestPresentationV1: (r) => wallet.requestPresentationV1(r) }, estate, itemId, setStep));
      await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setStep(undefined);
    }
  };

  return (
    <main>
      <h1>{COPY.heirTitle}</h1>
      <p>{COPY.heirIntro}</p>

      <section>
        <label>
          {COPY.heirNumber} <input value={index} onChange={(e) => setIndex(e.target.value.trim())} />
        </label>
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
          {view.status.kind !== "Challenge" && <p>{COPY.claimsNotOpen}</p>}
          <ol>
            {view.items.map((i) => (
              <li key={i.id}>
                Valuable {i.id + 1}: {i.kind === "Ccd" ? formatCcd(i.amountMicroCcd) : COPY.heldElsewhere}{" "}
                {i.released ? `(${COPY.handedOver})` : i.attestation ? `(${COPY.claimedBy(i.attestation.heir)})` : null}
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
            On-chain record: proof request <code>{result.requestAnchorTx}</code>, proof check <code>{result.auditAnchorTx}</code>, claim <code>{result.attestTx}</code>
          </p>
          <p>{COPY.releaseAfterWait}</p>
        </section>
      )}
      {error && <p role="alert">{error}</p>}
    </main>
  );
}
