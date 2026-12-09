/**
 * At most once every six hours, the agent's action log head (a hash chain over every heir chat
 * answer, paperwork draft, sponsor top-up, claim the agent opened, decline,
 * answer to another agent and liveness decision) is registered on-chain with
 * register_data when it has changed, so the log as it stood then can be checked against the
 * chain (GET /api/agent/log, verifyAgentLog.ts). The fee is
 * reserved against the sponsor's daily cap first; if the cap is spent, nothing
 * is sent and the next run tries again.
 */
import type { Spend } from "./spendCap.js";

export interface LogAnchorDeps {
  head(): { seq: number; chainHash: string } | undefined;
  last(): { day: string; chainHash: string } | undefined;
  /** Sends register_data; reserve is called with the maximum fee before anything is sent and may throw to refuse. */
  anchor(hash: Uint8Array, reserve: (maxFeeMicroCcd: bigint) => Spend | void): Promise<string>;
  /** Reserves against the sponsor daily cap; throws when the cap is spent. */
  reserve(maxFeeMicroCcd: bigint, what: string): Spend | void;
  record(a: { day: string; seq: number; chainHash: string; txHash: string; at: number }): void;
  now(): number;
  log(line: string): void;
}

export const LOG_ANCHOR_CHECK_MS = 3_600_000;
export const LOG_ANCHOR_SLOT_HOURS = 6;

/** The six-hour slot an anchor belongs to, as "YYYY-MM-DDTHH" (UTC); one anchor per slot. */
export function anchorSlot(now: number): string {
  const d = new Date(now);
  const h = Math.floor(d.getUTCHours() / LOG_ANCHOR_SLOT_HOURS) * LOG_ANCHOR_SLOT_HOURS;
  return `${d.toISOString().slice(0, 10)}T${String(h).padStart(2, "0")}`;
}

export type LogAnchorResult = "anchored" | "empty" | "unchanged" | "done-today" | "refused";

export async function anchorLogHead(d: LogAnchorDeps): Promise<LogAnchorResult> {
  const head = d.head();
  if (!head) return "empty";
  const last = d.last();
  const day = anchorSlot(d.now());
  if (last?.chainHash === head.chainHash) return "unchanged";
  if (last?.day === day) return "done-today";
  try {
    const txHash = await d.anchor(new Uint8Array(Buffer.from(head.chainHash, "hex")), (fee) => d.reserve(fee, "agent log anchor"));
    d.record({ day, seq: head.seq, chainHash: head.chainHash, txHash, at: d.now() });
    d.log(`agent log head ${head.chainHash} (entry ${head.seq}) anchored in ${txHash}`);
    return "anchored";
  } catch (e) {
    d.log(`agent log anchor not sent: ${(e as Error).message}`);
    return "refused";
  }
}
