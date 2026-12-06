import { COPY } from "../copy";
import { IdAppPairing } from "../wallet/IdAppPairing";
import { Fragment, useState, useSyncExternalStore } from "react";
import { wcLog } from "../wallet/wcLog";
import type { WalletStore } from "../wallet/store";
import { useWallet } from "../wallet/useWallet";
import { postJson, runIdTest, type IdTestStep } from "./flow";

const STEP_TEXT: Record<IdTestStep["step"], string> = { idle: "", done: "", failed: "", ...COPY.idtest.steps };
const T = COPY.idtest;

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
      <h1>{T.title}</h1>
      <p>{T.intro}</p>

      {connected ? (
        <section>
          <p>
            {state.kind === "cwallet" ? cw.connected : T.connected}
            {state.onTestnet ? T.onTestnet : T.notTestnet}.
          </p>
          <button disabled={busy} onClick={() => void runIdTest({ post: postJson, connectionId: () => wallet.connectionId(), requestPresentationV1: (r) => wallet.requestPresentationV1(r) }, setStep)}>
            {T.request}
          </button>
          <button className="secondary" disabled={busy} onClick={() => void wallet.disconnect()}>
            {COPY.disconnect}
          </button>
        </section>
      ) : (
        <section>
          <button disabled={state.status === "connecting"} onClick={() => void wallet.connect("idapp")}>
            {T.connect}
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
      {"anchorTx" in step && <p>{T.anchorTx} <code>{step.anchorTx}</code></p>}
      {step.step === "failed" && <p role="alert">{step.message}</p>}
      {step.step === "done" &&
        (step.report.ok ? (
          <section>
            <h2>{T.verified}</h2>
            {step.report.credentials?.map((c, i) => (
              <dl key={i}>
                <dt>{T.credential}</dt>
                <dd>{c.kind}</dd>
                {c.account && (<><dt>{T.account}</dt><dd><code>{c.account}</code></dd></>)}
                {c.validTo && (<><dt>{T.valid}</dt><dd>{T.validRange(c.validFrom ?? "", c.validTo, !!c.validThisMonth)}</dd></>)}
                {Object.entries(c.revealed).map(([k, v]) => (<Fragment key={k}><dt>{k}</dt><dd>{v}</dd></Fragment>))}
              </dl>
            ))}
          </section>
        ) : (
          <p role="alert">{T.refused(String(step.report.error))}</p>
        ))}
    </main>
  );
}
