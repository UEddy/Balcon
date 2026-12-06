import { COPY } from "../copy";
import { IdAppPairing } from "../wallet/IdAppPairing";
import { Fragment, useState } from "react";
import type { WalletStore } from "../wallet/store";
import { useWallet } from "../wallet/useWallet";
import { postJson, runIdTest, type IdTestStep } from "./flow";

const STEP_TEXT: Record<IdTestStep["step"], string> = {
  idle: "",
  anchoring: "Anchoring a proof request on testnet. This takes a few seconds.",
  "waiting-for-app": "Open the Concordium ID app and approve the request.",
  verifying: "Checking the proof on testnet.",
  done: "",
  failed: "",
};

/** Plain test page: proves the ID app answers our V1 request before anything depends on it. */
export function IdTestPage({ wallet }: { wallet: WalletStore }) {
  const state = useWallet(wallet);
  const [step, setStep] = useState<IdTestStep>({ step: "idle" });
  const busy = step.step === "anchoring" || step.step === "waiting-for-app" || step.step === "verifying";
  const connected = state.status === "connected" && state.kind === "idapp";

  return (
    <main>
      <h1>Balcon: ID app test</h1>
      <p>Concordium testnet. Reveals your ID document number to the Balcon backend, which shows only its last two characters.</p>

      {connected ? (
        <section>
          <p>Connected to the ID app{state.onTestnet ? " on testnet" : ", but not on testnet"}.</p>
          <button disabled={busy} onClick={() => void runIdTest({ post: postJson, connectionId: () => wallet.connectionId(), requestPresentationV1: (r) => wallet.requestPresentationV1(r) }, setStep)}>
            Request proof
          </button>
          <button disabled={busy} onClick={() => void wallet.disconnect()}>
            Disconnect
          </button>
        </section>
      ) : (
        <section>
          <button disabled={state.status === "connecting"} onClick={() => void wallet.connect("idapp")}>
            Connect Concordium ID app
          </button>
          {state.status === "connecting" && state.pairingLink ? <IdAppPairing wallet={wallet} link={state.pairingLink} /> : <p>{COPY.idAppScan}</p>}
          {state.status === "error" && <p role="alert">{state.message}</p>}
        </section>
      )}

      {STEP_TEXT[step.step] && <p>{STEP_TEXT[step.step]}</p>}
      {"anchorTx" in step && <p>Request anchor transaction: <code>{step.anchorTx}</code></p>}
      {step.step === "failed" && <p role="alert">{step.message}</p>}
      {step.step === "done" &&
        (step.report.ok ? (
          <section>
            <h2>Proof verified</h2>
            {step.report.credentials?.map((c, i) => (
              <dl key={i}>
                <dt>Credential</dt>
                <dd>{c.kind}</dd>
                {c.account && (<><dt>Account</dt><dd><code>{c.account}</code></dd></>)}
                {c.validTo && (<><dt>Valid</dt><dd>{c.validFrom} to {c.validTo}{c.validThisMonth ? "" : " (not valid this month)"}</dd></>)}
                {Object.entries(c.revealed).map(([k, v]) => (<Fragment key={k}><dt>{k}</dt><dd>{v}</dd></Fragment>))}
              </dl>
            ))}
          </section>
        ) : (
          <p role="alert">Proof refused: {step.report.error}</p>
        ))}
    </main>
  );
}
