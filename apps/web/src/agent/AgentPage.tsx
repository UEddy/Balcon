import { useState } from "react";
import { COPY, errorText } from "../copy";
import { fetchApi, ok } from "../estate/api";
import type { WalletStore } from "../wallet/store";
import { useWallet } from "../wallet/useWallet";
import { TESTNET_REGISTRY, parseRegistryPayload, sameParameter, type RegistryPayload } from "./registry";

/**
 * For the agent's owner only: sends a sign-ready payload from Concordium's Agent Registry
 * service (register, setAgentURI, setAgentWallet) from the Concordium Browser Wallet.
 */
export function AgentPage({ wallet }: { wallet: WalletStore }) {
  const state = useWallet(wallet);
  const [text, setText] = useState("");
  const [checked, setChecked] = useState<{ payload: RegistryPayload; schema: string }>();
  const [tx, setTx] = useState<string>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const account = state.status === "connected" && state.kind === "browser" && state.onTestnet ? state.account : undefined;

  const check = async () => {
    setError("");
    setChecked(undefined);
    setTx(undefined);
    try {
      const payload = parseRegistryPayload(text);
      const { moduleSchemaBase64 } = ok<{ moduleSchemaBase64: string }>(await fetchApi.get("/api/registry/schema"));
      if (!sameParameter(payload, moduleSchemaBase64)) throw new Error("registry-parameter-mismatch");
      setChecked({ payload, schema: moduleSchemaBase64 });
    } catch (e) {
      setError(errorText(e));
    }
  };

  const send = async () => {
    if (!checked) return;
    setError("");
    setBusy(true);
    try {
      setTx(await wallet.sendSchemaUpdate(TESTNET_REGISTRY, checked.payload.receiveName, checked.payload.parameterJson, checked.schema, checked.payload.energy));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main>
      <h1>{COPY.agent.title}</h1>
      <p>{COPY.agent.intro}</p>
      {account ? (
        <p>
          {COPY.agent.sender} <code>{account}</code>
        </p>
      ) : (
        <button disabled={state.status === "connecting"} onClick={() => void wallet.connect("browser")}>
          {COPY.agent.connect}
        </button>
      )}
      <label>
        {COPY.agent.paste}
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={10} spellCheck={false} />
      </label>
      <button disabled={!text.trim()} onClick={() => void check()}>
        {COPY.agent.check}
      </button>
      {checked && (
        <section>
          <p>{COPY.agent.summary(checked.payload.receiveName, `${TESTNET_REGISTRY.index},${TESTNET_REGISTRY.subindex}`, checked.payload.energy.toString())}</p>
          <pre>{JSON.stringify(checked.payload.parameterJson, null, 2)}</pre>
          <p>{COPY.agent.matches}</p>
          <button disabled={!account || busy} onClick={() => void send()}>
            {COPY.agent.send}
          </button>
        </section>
      )}
      {tx && (
        <p>
          {COPY.agent.sent} <code>{tx}</code>
        </p>
      )}
      {error && <p role="alert">{error}</p>}
    </main>
  );
}
