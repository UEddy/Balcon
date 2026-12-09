import { useState } from "react";
import { COPY } from "../copy";
import { RUN_CONTRACTS, RUN_OF, agentTxs, checkAgentTx, checkAnchors, checkEvidence, checkBadge, checkLog, contractState, decisions, fetchLog, type ContractState, type Decision } from "./liveCheck";

const L = COPY.judges.live;

type Row = { state: "wait" } | { state: "ok" | "bad"; text: string; extra?: string };

interface Result {
  log: Row;
  anchors: Row;
  badge: Row;
  backend: Row;
  agentTx?: Row;
  evidence?: Row;
  contracts: (ContractState | { index: number; error: true })[];
  decisions: Decision[];
}

const fetchFn = (url: string, init?: RequestInit) => fetch(url, { cache: "no-store", ...init });

function Status({ title, row }: { title: string; row: Row }) {
  return (
    <li className={`live-row live-${row.state}`}>
      <span className="live-mark" aria-hidden="true">
        {row.state === "ok" ? "✓" : row.state === "bad" ? "✕" : "…"}
      </span>
      <span>
        <strong>{title}</strong>
        {row.state !== "wait" && <span className="live-text">{row.text}</span>}
        {row.state !== "wait" && row.extra && <span className="live-text">{row.extra}</span>}
      </span>
    </li>
  );
}

/** The backend anchors the head in six-hour slots (00, 06, 12, 18 UTC), checking hourly: due within an hour of the next slot. */
export function nextAnchorDue(now: Date, lastSlot: string | undefined): string {
  const h = Math.floor(now.getUTCHours() / 6) * 6;
  const current = `${now.toISOString().slice(0, 10)}T${String(h).padStart(2, "0")}`;
  // This slot not anchored yet: the next hourly check anchors it. Otherwise the next slot's first check does.
  const due = lastSlot === current ? Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), h + 6) + 3_600_000 : now.getTime() + 3_600_000;
  return new Date(due).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function ruleLine(all: Decision[]): string {
  const differing = all.filter((d) => d.rule && d.rule !== d.action).map((d) => d.seq).sort((a, b) => a - b);
  return L.ruleSummary(all.filter((d) => d.rule).length, differing.length, differing.join(", "));
}

/** Every decision where the model departed from the rule, then the latest others, at most eight. */
function shown(all: Decision[]): Decision[] {
  const differs = all.filter((d) => d.rule && d.rule !== d.action);
  const rest = all.filter((d) => !differs.includes(d)).slice(0, Math.max(0, 8 - differs.length));
  return [...differs, ...rest].sort((a, b) => b.seq - a.seq);
}

/** Zero setup: the judge's browser checks the log, its on-chain anchors, the badge and the run contracts itself. */
export function LiveCheck() {
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  async function run() {
    setRunning(true);
    const r: Result = { log: { state: "wait" }, anchors: { state: "wait" }, badge: { state: "wait" }, backend: { state: "wait" }, contracts: [], decisions: [] };
    setResult({ ...r });
    let txs: ReturnType<typeof agentTxs> = [];
    try {
      const { entries, anchors, genesis } = await fetchLog(fetchFn);
      txs = agentTxs(entries).slice(0, 3);
      const c = await checkLog(entries, anchors, genesis);
      r.log = c.ok ? { state: "ok", text: L.logOk(c.rows, c.decisions) } : { state: "bad", text: L.logBad(c.seq, c.problem) };
      r.decisions = decisions(entries);
      setResult({ ...r });
      const a = await checkAnchors(fetchFn, anchors);
      const lastAnchored = anchors.reduce((m, x) => Math.max(m, x.seq), 0);
      r.anchors = a.ok
        ? { state: "ok", text: L.anchorsOk(a.checked), ...(lastAnchored < entries.length ? { extra: L.anchorsLater(lastAnchored, entries.length, nextAnchorDue(new Date(), anchors.at(-1)?.day)) } : {}) }
        : { state: "bad", text: L.anchorsBad(a.failed.length) };
    } catch {
      if (r.log.state === "wait") r.log = { state: "bad", text: L.failed };
      if (r.anchors.state === "wait") r.anchors = { state: "bad", text: L.failed };
    }
    setResult({ ...r });
    try {
      const b = await checkBadge(fetchFn);
      r.badge = b.ok ? { state: "ok", text: L.badgeOk } : { state: "bad", text: L.badgeBad(b.issues.join(", ")) };
    } catch {
      r.badge = { state: "bad", text: L.failed };
    }
    setResult({ ...r });
    let executor = "";
    try {
      const c = (await (await fetchFn("/api/config")).json()) as { release?: string | null; executor?: string };
      executor = c.executor ?? "";
      r.backend = c.release ? { state: "ok", text: L.backendOk(c.release) } : { state: "bad", text: L.backendUnknown };
    } catch {
      r.backend = { state: "bad", text: L.failed };
    }
    if (txs.length > 0) {
      r.agentTx = { state: "wait" };
      setResult({ ...r });
      const ok = await Promise.all(txs.map((t) => checkAgentTx(fetchFn, t, executor).catch(() => false)));
      const bad = txs.filter((_, i) => !ok[i]).map((t) => t.seq);
      r.agentTx = bad.length === 0 ? { state: "ok", text: L.agentTxOk(txs.length, txs.map((t) => `${t.contract} (row ${t.seq})`).join(", ")) } : { state: "bad", text: L.agentTxBad(bad.join(", ")) };
    }
    setResult({ ...r });
    const withEvidence = r.decisions.filter((d) => d.evidence && typeof d.signed === "boolean").slice(0, 5);
    if (withEvidence.length > 0) {
      r.evidence = { state: "wait" };
      setResult({ ...r });
      const checks = await Promise.all(withEvidence.map((d) => checkEvidence(fetchFn, d).catch(() => undefined)));
      const done = checks.filter((c) => c !== undefined);
      const differ = done.filter((c) => !c.agrees).map((c) => c.seq);
      r.evidence =
        done.length === 0
          ? { state: "bad", text: L.failed }
          : differ.length === 0
            ? { state: "ok", text: L.evidenceOk(done.length, done.map((c) => `row ${c.seq}: ${c.signedOnChain}`).join(", ")) }
            : { state: "bad", text: L.evidenceDiffers(differ.join(", ")) };
    }
    setResult({ ...r });
    r.contracts = await Promise.all(RUN_CONTRACTS.map((i) => contractState(fetchFn, i).catch(() => ({ index: i, error: true as const }))));
    setResult({ ...r });
    setRunning(false);
  }

  return (
    <section className="j-live" aria-live="polite">
      <h2>{L.title}</h2>
      <p>{L.lead}</p>
      <button type="button" onClick={() => void run()} disabled={running}>
        {running ? L.running : result ? L.again : L.button}
      </button>
      {result && (
        <>
          <ul className="live-list">
            <Status title={L.logTitle} row={result.log} />
            <Status title={L.anchorsTitle} row={result.anchors} />
            <Status title={L.badgeTitle} row={result.badge} />
            <Status title={L.backendTitle} row={result.backend} />
            {result.agentTx && <Status title={L.agentTxTitle} row={result.agentTx} />}
            {result.evidence && <Status title={L.evidenceTitle} row={result.evidence} />}
          </ul>
          {result.decisions.length > 0 && (
            <div className="live-block">
              <h3>{L.decisionsTitle}</h3>
              <p>{ruleLine(result.decisions)}</p>
              <ul>
                {shown(result.decisions).map((d) => (
                  <li key={d.seq}>
                    <strong>{L.decision(L.kinds[d.kind], d.action)}</strong> <span className="live-text">“{d.reason}”</span>
                    <small>
                      {" "}
                      {d.contract.replace(",0", "")}, row {d.seq}
                      {d.model ? `, ${d.model}` : ""}
                    </small>
                    {d.rule && <small className={d.rule === d.action ? "live-rule" : "live-rule live-differs"}> {d.rule === d.action ? L.ruleSame : L.ruleDiffers(d.rule)}</small>}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {result.contracts.length > 0 && (
            <div className="live-block">
              <h3>{L.contractsTitle}</h3>
              <ul>
                {result.contracts.map((c) => (
                  <li key={c.index}>{"error" in c ? `${c.index} (${RUN_OF[c.index] ?? ""}): ${L.failed}` : L.contract(c.index, RUN_OF[c.index] ?? "", c.status, c.released, c.items, c.balconAgrees)}</li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}

