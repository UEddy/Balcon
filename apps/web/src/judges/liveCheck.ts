/**
 * "Check it live" on /judges: everything runs in the judge's browser and sends
 * nothing. It rebuilds Balcon's public action log hash by hash (the same
 * checks as services/backend/src/verifyLog.ts), reads each anchor's
 * register_data transaction from Concordium's testnet wallet-proxy, runs the
 * Agent Registry's badge check, and reads the recorded contracts' live state.
 */

export const WALLET_PROXY = "https://wallet-proxy.testnet.concordium.com";
export const BADGE_CHECK = "https://agent-registry-mcp.concordium.com/v1/check-badge/JyP9XQ1VyQ8dYhJ51Hg2x";
/** The recorded runs' contracts, as in docs/testnet-run.md. */
export const RUN_CONTRACTS = [13329, 13345, 13346, 13347, 13348, 13349, 13350, 13334] as const;
/** Which run each contract belongs to, for its label. */
export const RUN_OF: Record<number, string> = {
  13329: "run 2",
  13345: "run 3",
  13346: "run 5",
  13347: "run 6",
  13348: "runs 7 and 8",
  13349: "run 9",
  13350: "run 10",
  13334: "runs 11 and 12",
};

export interface LogEntry {
  seq: number;
  record: string;
  recordHash: string;
  chainHash: string;
  detail: string | null;
}
export interface LogAnchor {
  day: string;
  seq: number;
  chainHash: string;
  txHash: string;
}
export interface Decision {
  seq: number;
  contract: string;
  kind: "liveness" | "open-or-grace";
  action: string;
  reason: string;
  model: string | null;
  /** What the fixed rule decides on the same published inputs; undefined if the inputs are missing. */
  rule?: string;
}

/**
 * The fixed rules, as in services/backend/src/livenessAgent.ts (ruleDecision) and
 * openDecision.ts (ruleOpenDecision). Run on a decision's published inputs, they
 * show where the model's choice differs from what the rule alone would have done.
 */
export function ruleAction(kind: Decision["kind"], input: Record<string, unknown>): string | undefined {
  if (kind === "liveness") {
    if (typeof input.elapsedFraction !== "number") return undefined;
    if (input.elapsedFraction < 0.5) return "wait";
    return input.ownerSignedOnChainSinceCheckin === true ? "wait" : "remind";
  }
  if (typeof input.graceMinutesLeft !== "number") return undefined;
  return input.ownerSignedOnChainSinceCheckin === true && input.graceMinutesLeft > 0 ? "grace" : "open";
}

type Fetch = (url: string) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

const toHex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
const fromHex = (h: string) => new Uint8Array((h.match(/../g) ?? []).map((x) => parseInt(x, 16)));

async function sha256(data: string | Uint8Array): Promise<string> {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  return toHex(await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>));
}

export type LogCheck = { ok: true; rows: number; head: string; decisions: number } | { ok: false; seq: number; problem: string };

/** The same checks as verifyLog.ts: record hashes, the chain, published decision records, and anchors naming chain hashes the log reached. */
export async function checkLog(entries: LogEntry[], anchors: LogAnchor[], genesis = "00".repeat(32)): Promise<LogCheck> {
  let prev = genesis;
  let decisions = 0;
  const chainAt = new Map<number, string>();
  for (const [i, e] of entries.entries()) {
    if (e.seq !== (entries[i - 1]?.seq ?? 0) + 1) return { ok: false, seq: e.seq, problem: "a row is missing before this one" };
    if ((await sha256(e.record)) !== e.recordHash) return { ok: false, seq: e.seq, problem: "the record does not hash to its record hash" };
    const chain = await sha256(fromHex(prev + e.recordHash));
    if (chain !== e.chainHash) return { ok: false, seq: e.seq, problem: "the chain hash does not follow from the row before" };
    if (e.detail !== null) {
      const output = (JSON.parse(e.record) as { output: string }).output;
      if ((await sha256(e.detail)) !== output) return { ok: false, seq: e.seq, problem: "the published decision record does not hash to the row's output hash" };
      decisions++;
    }
    chainAt.set(e.seq, chain);
    prev = chain;
  }
  for (const a of anchors) {
    if (chainAt.get(a.seq) !== a.chainHash) return { ok: false, seq: a.seq, problem: "an anchor names a chain hash the log does not have at that row" };
  }
  return { ok: true, rows: entries.length, head: prev, decisions };
}

/** The agent's decisions, newest first, from the published decision records. */
export function decisions(entries: LogEntry[]): Decision[] {
  const out: Decision[] = [];
  for (const e of entries) {
    if (e.detail === null) continue;
    const action = (JSON.parse(e.record) as { action: string }).action;
    if (action !== "liveness-decision" && action !== "open-decision") continue;
    const d = JSON.parse(e.detail) as { contract: string; action: string; reason: string; model: string | null; input?: Record<string, unknown> };
    const kind = action === "liveness-decision" ? "liveness" : "open-or-grace";
    const rule = d.input ? ruleAction(kind, d.input) : undefined;
    out.push({ seq: e.seq, contract: d.contract, kind, action: d.action, reason: d.reason, model: d.model, ...(rule ? { rule } : {}) });
  }
  return out.reverse();
}

async function getJson<T>(fetchFn: Fetch, url: string): Promise<T> {
  const r = await fetchFn(url);
  if (!r.ok) throw new Error(`${url} answered ${r.status}`);
  return (await r.json()) as T;
}

export async function fetchLog(fetchFn: Fetch, base = ""): Promise<{ entries: LogEntry[]; anchors: LogAnchor[]; genesis: string }> {
  const entries: LogEntry[] = [];
  let genesis = "00".repeat(32);
  for (let from: number | null = 1; from !== null; ) {
    const page: { genesis: string; entries: LogEntry[]; next: number | null } = await getJson(fetchFn, `${base}/api/agent/log?from=${from}`);
    genesis = page.genesis;
    entries.push(...page.entries);
    from = page.next;
  }
  const { anchors } = await getJson<{ anchors: LogAnchor[] }>(fetchFn, `${base}/api/agent/log/anchors`);
  return { entries, anchors, genesis };
}

/** Reads each anchor's transaction from testnet: finalized, successful, and registering exactly the chain hash. */
export async function checkAnchors(fetchFn: Fetch, anchors: LogAnchor[]): Promise<{ ok: boolean; checked: number; failed: string[] }> {
  const failed: string[] = [];
  for (const a of anchors) {
    try {
      const s = await getJson<{ status?: string; outcome?: string; registeredData?: string }>(fetchFn, `${WALLET_PROXY}/v0/submissionStatus/${a.txHash}`);
      if (s.status !== "finalized" || s.outcome !== "success" || s.registeredData !== a.chainHash) failed.push(a.txHash);
    } catch {
      failed.push(a.txHash);
    }
  }
  return { ok: failed.length === 0, checked: anchors.length, failed };
}

export interface AgentTx {
  seq: number;
  kind: "open-claims" | "take-over";
  contract: number;
  tx: string;
}

/** The agent's own contract calls whose log rows publish their record, newest first. */
export function agentTxs(entries: LogEntry[]): AgentTx[] {
  const out: AgentTx[] = [];
  for (const e of entries) {
    if (e.detail === null) continue;
    const action = (JSON.parse(e.record) as { action: string }).action;
    if (action !== "open-claims" && action !== "take-over") continue;
    const d = JSON.parse(e.detail) as { openClaims?: string; takeOver?: string; tx: string };
    const m = /^<(\d+),\d+>$/.exec(d.openClaims ?? d.takeOver ?? "");
    if (m) out.push({ seq: e.seq, kind: action, contract: Number(m[1]), tx: d.tx });
  }
  return out.reverse();
}

/**
 * Reads the transaction a log row names from testnet itself: it must be finalized, successful,
 * sent by Balcon's executor, and call that entrypoint on that contract.
 */
export async function checkAgentTx(fetchFn: Fetch, t: AgentTx, executor: string): Promise<boolean> {
  const s = await getJson<{ status?: string; outcome?: string; sender?: string; trace?: { type?: string; address?: { index?: number }; receiveName?: string }[] }>(
    fetchFn,
    `${WALLET_PROXY}/v0/submissionStatus/${t.tx}`,
  );
  const entrypoint = t.kind === "open-claims" ? "balcon_estate.openChallenge" : "balcon_estate.takeOver";
  return (
    s.status === "finalized" &&
    s.outcome === "success" &&
    s.sender === executor &&
    (s.trace ?? []).some((u) => u.type === "updated" && u.address?.index === t.contract && u.receiveName === entrypoint)
  );
}

export async function checkBadge(fetchFn: Fetch): Promise<{ ok: boolean; cardSha256?: string; issues: string[] }> {
  const b = await getJson<{ badge_valid?: boolean; card_sha256?: string; issues?: string[]; checks?: Record<string, unknown> }>(fetchFn, BADGE_CHECK);
  // Most checks are true or false; a few describe (badge_embedding: "extension") and are not pass or fail.
  const failedChecks = Object.entries(b.checks ?? {})
    .filter(([, v]) => v === false)
    .map(([k]) => k);
  const issues = [...(b.issues ?? []), ...failedChecks];
  return { ok: b.badge_valid === true && issues.length === 0, ...(b.card_sha256 ? { cardSha256: b.card_sha256 } : {}), issues };
}

export interface ContractState {
  index: number;
  status: string;
  items: number;
  released: number;
  attested: number;
}

export async function contractState(fetchFn: Fetch, index: number, base = ""): Promise<ContractState> {
  const v = await getJson<{ status: { kind: string }; items: { released: boolean; attestation: unknown }[] }>(fetchFn, `${base}/api/estates/${index}/0`);
  return {
    index,
    status: v.status.kind,
    items: v.items.length,
    released: v.items.filter((i) => i.released).length,
    attested: v.items.filter((i) => i.attestation !== null && i.attestation !== undefined).length,
  };
}
