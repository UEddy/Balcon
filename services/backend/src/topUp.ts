/**
 * Balcon earns fees over x402 and pays its own costs, including sponsoring.
 *
 * Owners pay the setup and yearly fees to the executor account. When the
 * sponsor account, which pays owners' transaction fees, runs below a
 * threshold, the executor sends it a top-up from those fees: never more than
 * it has earned and not yet sent, and never more in one UTC day than the
 * sponsor's daily cap. The transfer's own fee is reserved against that cap
 * too. Estate funds are never touched: they are held by each estate's
 * contract, not by the executor account, and nothing here calls a contract.
 * Every top-up is recorded and written to the agent's action log.
 */
import { createHash } from "node:crypto";
import type { ActionEntry } from "./heirChat.js";
import type { Spend } from "./spendCap.js";

export interface TopUpSettings {
  /** Top up when the sponsor's available balance is below this, in microCCD. */
  belowMicroCcd: bigint;
  /** Most one top-up sends, in microCCD. */
  amountMicroCcd: bigint;
  /** The sponsor's daily cap: also the most sent in top-ups per UTC day. */
  dailyCapMicroCcd: bigint;
}

export interface TopUpRecord {
  txHash: string;
  day: string;
  amountMicroCcd: bigint;
  at: number;
}

export interface TopUpDeps {
  settings: TopUpSettings;
  sponsorBalance(): Promise<bigint>;
  executorBalance(): Promise<bigint>;
  /** Every fee counted so far. */
  feesEarned(): bigint;
  /** What was sent in top-ups, in all or on one UTC day. */
  toppedUp(day?: string): bigint;
  /**
   * Sends a plain CCD transfer from the executor to the sponsor and waits for
   * it to finalize. reserve is called with its maximum fee first and may throw
   * to refuse; submitted is called as soon as the node accepts it.
   */
  send(amountMicroCcd: bigint, reserve: (maxFeeMicroCcd: bigint) => Spend | void, submitted: (txHash: string) => void): Promise<string>;
  /** Reserves against the sponsor daily cap; throws when the cap is spent. */
  reserve(maxFeeMicroCcd: bigint, what: string): Spend | void;
  record(t: TopUpRecord): void;
  logAction(e: ActionEntry): void;
  log(line: string): void;
  now(): number;
}

export type TopUpResult =
  | { done: true; txHash: string; amountMicroCcd: bigint }
  | { done: false; reason: "not-needed" | "no-earnings" | "daily-cap" | "executor-short" | "refused" };

/** The SHA-256 the action log keeps for a top-up: of its amount, day and transaction. */
export function topUpHash(t: TopUpRecord): string {
  return createHash("sha256").update(JSON.stringify({ topUp: t.amountMicroCcd.toString(), day: t.day, tx: t.txHash })).digest("hex");
}

/** One check: tops up the sponsor if it needs it and the rules allow. Never throws. */
export async function topUpSponsor(d: TopUpDeps): Promise<TopUpResult> {
  try {
    const { belowMicroCcd, amountMicroCcd, dailyCapMicroCcd } = d.settings;
    if ((await d.sponsorBalance()) >= belowMicroCcd) return { done: false, reason: "not-needed" };

    const unspent = d.feesEarned() - d.toppedUp();
    if (unspent <= 0n) {
      d.log("sponsor below threshold, but no fee earnings are left to top it up from");
      return { done: false, reason: "no-earnings" };
    }
    const now = d.now();
    const day = new Date(now).toISOString().slice(0, 10);
    const todayLeft = dailyCapMicroCcd - d.toppedUp(day);
    const amount = [amountMicroCcd, unspent, todayLeft].reduce((a, b) => (b < a ? b : a));
    if (amount <= 0n) {
      d.log(`sponsor below threshold, but today's top-ups already reached the daily cap of ${dailyCapMicroCcd} microCCD`);
      return { done: false, reason: "daily-cap" };
    }
    if ((await d.executorBalance()) < amount) {
      d.log(`sponsor below threshold, but the executor holds less than the ${amount} microCCD top-up`);
      return { done: false, reason: "executor-short" };
    }

    // Counted the moment the node accepts it, so a transfer whose finalization
    // is slow or never confirmed here still counts against earnings and the cap.
    let record: TopUpRecord | undefined;
    const txHash = await d.send(
      amount,
      (fee) => d.reserve(fee, "sponsor top-up"),
      (hash) => {
        record = { txHash: hash, day, amountMicroCcd: amount, at: now };
        d.record(record);
      },
    );
    if (!record) {
      record = { txHash, day, amountMicroCcd: amount, at: now };
      d.record(record);
    }
    d.logAction({ action: "sponsor-top-up", outputHash: topUpHash(record), wording: "rule", model: null, at: now });
    d.log(`sponsor topped up with ${amount} microCCD from fee earnings: ${txHash}`);
    return { done: true, txHash, amountMicroCcd: amount };
  } catch (e) {
    d.log(`sponsor top-up not sent: ${(e as Error).message}`);
    return { done: false, reason: "refused" };
  }
}

/** How often the sponsor's balance is checked. */
export const TOP_UP_CHECK_MS = 10 * 60_000;
