/**
 * Checks Balcon's public action log (GET /api/agent/log): each row's record
 * hashes to its record hash, each chain hash is SHA-256(previous chain hash,
 * record hash), a published detail hashes to the row's output hash, and every
 * anchor names a chain hash the log actually reached. The anchors themselves
 * are then read from the chain by verifyAgentLog.ts.
 */
import { createHash } from "node:crypto";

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

const sha256 = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");

export type LogCheck = { ok: true; rows: number; head: string; decisions: number } | { ok: false; seq: number; problem: string };

export function checkLog(entries: LogEntry[], anchors: LogAnchor[], genesis = "00".repeat(32)): LogCheck {
  let prev = genesis;
  let decisions = 0;
  const chainAt = new Map<number, string>();
  for (const [i, e] of entries.entries()) {
    if (e.seq !== (entries[i - 1]?.seq ?? 0) + 1) return { ok: false, seq: e.seq, problem: "a row is missing before this one" };
    if (sha256(e.record) !== e.recordHash) return { ok: false, seq: e.seq, problem: "the record does not hash to its record hash" };
    const chain = sha256(Buffer.from(prev + e.recordHash, "hex"));
    if (chain !== e.chainHash) return { ok: false, seq: e.seq, problem: "the chain hash does not follow from the row before" };
    if (e.detail !== null) {
      const output = (JSON.parse(e.record) as { output: string }).output;
      if (sha256(e.detail) !== output) return { ok: false, seq: e.seq, problem: "the published detail does not hash to the row's output hash" };
      decisions++;
    }
    chainAt.set(e.seq, chain);
    prev = chain;
  }
  for (const a of anchors) {
    if (chainAt.get(a.seq) !== a.chainHash) return { ok: false, seq: a.seq, problem: `the anchor of ${a.day} names a chain hash the log does not have at this row` };
  }
  return { ok: true, rows: entries.length, head: prev, decisions };
}
