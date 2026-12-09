import { useState } from "react";
import { COPY } from "../copy";
import { RUN_CONTRACTS, checkAnchors, checkBadge, checkLog, contractState, decisions, fetchLog, type ContractState, type Decision } from "./liveCheck";

const L = COPY.judges.live;

type Row = { state: "wait" } | { state: "ok" | "bad"; text: string; extra?: string };

interface Result {
  log: Row;
  anchors: Row;
  badge: Row;
  contracts: (ContractState | { index: number; error: true })[];
  decisions: Decision[];
}

const fetchFn = (url: string) => fetch(url, { cache: "no-store" });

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

/** Zero setup: the judge's browser checks the log, its on-chain anchors, the badge and the run contracts itself. */
export function LiveCheck() {
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  async function run() {
    setRunning(true);
    const r: Result = { log: { state: "wait" }, anchors: { state: "wait" }, badge: { state: "wait" }, contracts: [], decisions: [] };
    setResult({ ...r });
    try {
      const { entries, anchors, genesis } = await fetchLog(fetchFn);
      const c = await checkLog(entries, anchors, genesis);
      r.log = c.ok ? { state: "ok", text: L.logOk(c.rows, c.decisions) } : { state: "bad", text: L.logBad(c.seq, c.problem) };
      r.decisions = decisions(entries).slice(0, 4);
      setResult({ ...r });
      const a = await checkAnchors(fetchFn, anchors);
      const lastAnchored = anchors.reduce((m, x) => Math.max(m, x.seq), 0);
      r.anchors = a.ok
        ? { state: "ok", text: L.anchorsOk(a.checked), ...(lastAnchored < entries.length ? { extra: L.anchorsLater(lastAnchored) } : {}) }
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
          </ul>
          {result.decisions.length > 0 && (
            <div className="live-block">
              <h3>{L.decisionsTitle}</h3>
              <ul>
                {result.decisions.map((d) => (
                  <li key={d.seq}>
                    <strong>{L.decision(L.kinds[d.kind], d.action)}</strong> <span className="live-text">“{d.reason}”</span>
                    <small>
                      {" "}
                      {d.contract.replace(",0", "")}, row {d.seq}
                      {d.model ? `, ${d.model}` : ""}
                    </small>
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
                  <li key={c.index}>{"error" in c ? `${c.index}: ${L.failed}` : L.contract(c.index, c.status, c.released, c.items)}</li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}

