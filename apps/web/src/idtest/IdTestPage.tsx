import { COPY } from "../copy";
import { IdAppPairing } from "../wallet/IdAppPairing";
import { Fragment, useState, useSyncExternalStore } from "react";
import { wcLog } from "../wallet/wcLog";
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
  const connected = state.status === "connected" && (state.kind === "idapp" || state.kind === "cwallet");
  const log = useSyncExternalStore(wcLog.subscribe, wcLog.lines);
  const cw = COPY.cwallet;

  return (
    <main>
      <h1>Balcon: ID app test</h1>
      <p>Concordium testnet. Reveals your ID document number to the Balcon backend, which shows only its last two characters.</p>

      {connected ? (
        <section>
          <p>
            {state.kind === "cwallet" ? cw.connected : "Connected to the ID app"}
            {state.onTestnet ? " on testnet" : ", but not on testnet"}.
          </p>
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
          {state.status === "connecting" && state.kind === "idapp" && state.pairingLink ? <IdAppPairing wallet={wallet} link={state.pairingLink} /> : <p>{COPY.idAppScan}</p>}
          <h2>{cw.title}</h2>
          <p>{cw.intro}</p>
          <button disabled={state.status === "connecting"} onClick={() => void wallet.connect("cwallet")}>
            {cw.connect}
          </button>
          {state.status === "connecting" && state.kind === "cwallet" && state.pairingLink && (
            <IdAppPairing wallet={wallet} link={state.pairingLink} texts={{ alt: cw.qrAlt, scan: cw.scan, open: cw.open }} />
          )}
          {state.status === "error" && <p role="alert">{state.message}</p>}
        </section>
      )}

      <section>
        <h2>{cw.logTitle}</h2>
        <p>
          <small>{cw.logNote}</small>
        </p>
        {log.length ? (
          <pre style={{ whiteSpace: "pre-wrap" }}>{log.join("\n")}</pre>
        ) : (
          <p>{cw.logEmpty}</p>
        )}
        <button onClick={() => wcLog.clear()}>{cw.clear}</button>
      </section>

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
