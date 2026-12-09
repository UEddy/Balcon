import { useState } from "react";
import { AccountAddress } from "@concordium/web-sdk";
import { COPY } from "../copy";
import { fetchApi } from "../estate/api";
import { realWaiter, setBackupExecutor, type AppConfig, type EstateRef, type FlowWallet } from "../estate/flows";
import { shortAddress, type EstateJson } from "./OwnerPage";

const B = COPY.backup;

/** Why an account cannot be the owner's backup executor, or undefined if it can. */
export function backupProblem(account: string, owner: string, executor: string): string | undefined {
  if (!/^[1-9A-HJ-NP-Za-km-z]{50}$/.test(account)) return B.notAccount;
  try {
    AccountAddress.fromBase58(account);
  } catch {
    return B.notAccount;
  }
  if (account === owner || account === executor) return B.notYou;
  return undefined;
}

/**
 * Settings: the owner names a backup executor (setExecutors, sponsored), who
 * may take Balcon's place if Balcon stops confirming claims. Shown only for
 * estates whose contract has it.
 */
export function IfBalconStops(p: {
  estate: EstateRef;
  view: EstateJson;
  config: AppConfig;
  wallet: FlowWallet;
  busy: boolean;
  run: (label: string, f: () => Promise<string | void>) => Promise<void>;
  refresh: () => Promise<void>;
}) {
  const [input, setInput] = useState("");
  const [problem, setProblem] = useState<string>();
  const save = (backup: string | null) =>
    void p.run("backup", async () => {
      const tx = await setBackupExecutor(fetchApi, p.wallet, p.estate, p.config.executor, backup, realWaiter);
      setInput("");
      await p.refresh();
      return B.done(tx);
    });
  return (
    <section className="setting">
      <h2>{B.title}</h2>
      <p className="muted">{B.intro}</p>
      <p>{p.view.backup ? B.current(shortAddress(p.view.backup)) : B.none}</p>
      {p.view.status.kind !== "Active" ? (
        <p className="muted">{B.onlyWhileActive}</p>
      ) : (
        <>
          <div className="button-row">
            <input aria-label={B.placeholder} placeholder={B.placeholder} value={input} onChange={(e) => setInput(e.target.value.trim())} size={24} />
            <button
              className="secondary"
              disabled={p.busy || input.length === 0}
              onClick={() => {
                const why = backupProblem(input, p.view.owner, p.config.executor);
                setProblem(why);
                if (!why) save(input);
              }}
            >
              {B.save}
            </button>
            {p.view.backup && (
              <button className="secondary" disabled={p.busy} onClick={() => save(null)}>
                {B.remove}
              </button>
            )}
          </div>
          {problem && <p role="alert">{problem}</p>}
        </>
      )}
    </section>
  );
}
