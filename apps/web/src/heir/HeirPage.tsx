import { useState } from "react";
import type { WalletStore } from "../wallet/store";
import { useWallet } from "../wallet/useWallet";
import { fetchApi, ok } from "../estate/api";
import { formatCcd } from "../estate/ccd";
import { claimItem, type EstateRef } from "../estate/flows";

interface EstateJson {
  status: { kind: string; since?: string };
  challengePeriodMs: string;
  items: { id: number; kind: string; amountMicroCcd: string; attestation: { heir: string; at: string } | null; released: boolean }[];
}

const STEP_TEXT = {
  anchoring: "Anchoring your proof request on testnet.",
  "waiting-for-app": "Open the Concordium ID app and approve the request.",
  checking: "Checking your proof and attesting your claim on-chain.",
} as const;

/** Parses an estate link such as /heir?estate=7001&item=0. */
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
      setError((e as Error).message);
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
      setError((e as Error).message);
    } finally {
      setStep(undefined);
    }
  };

  return (
    <main>
      <h1>Balcon: claim as an heir</h1>
      <p>You need no CCD and sign no transaction. You approve one proof in the Concordium ID app, revealing your document number only to the executor, which checks it against the owner's sealed record.</p>

      <section>
        <label>
          Estate number <input value={index} onChange={(e) => setIndex(e.target.value.trim())} />
        </label>
        <button disabled={!estate} onClick={() => void load()}>
          Look up
        </button>
      </section>

      {view && (
        <section>
          <p>
            Status {view.status.kind}
            {view.status.since ? ` since ${new Date(view.status.since).toLocaleString()}` : ""}.
          </p>
          {view.status.kind !== "Challenge" && <p>Claims open once the owner has missed their check-in and the estate is in Challenge.</p>}
          <ol>
            {view.items.map((i) => (
              <li key={i.id}>
                Item {i.id}: {i.kind === "Ccd" ? formatCcd(i.amountMicroCcd) : "held elsewhere"}{" "}
                {i.released ? "(released)" : i.attestation ? `(claimed by ${i.attestation.heir}; released after the challenge period)` : null}
                {view.status.kind === "Challenge" && !i.attestation && !i.released && (
                  <button disabled={!connected || !!step} onClick={() => void claim(i.id)}>
                    Claim this item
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
            Concordium ID app connected. <button onClick={() => void wallet.disconnect()}>Disconnect</button>
          </p>
        ) : (
          <button disabled={state.status === "connecting"} onClick={() => void wallet.connect("idapp")}>
            Connect Concordium ID app
          </button>
        )}
        {state.status === "error" && <p role="alert">{state.message}</p>}
      </section>

      {step && <p>{STEP_TEXT[step]}</p>}
      {result && (
        <section>
          <h2>Claim attested</h2>
          <p>
            Payout account (the one behind your proof): <code>{result.heir}</code>
          </p>
          <p>
            Proof request anchor <code>{result.requestAnchorTx}</code>, audit anchor <code>{result.auditAnchorTx}</code>, attestation <code>{result.attestTx}</code>
          </p>
          <p>The executor releases the item after the challenge period, if the owner does not check in first.</p>
        </section>
      )}
      {error && <p role="alert">{error}</p>}
    </main>
  );
}
