/**
 * The agent opens claims on its own. Once an Active estate's check-in
 * deadline has passed, with the same margin for the chain's clock as the
 * heir's button, the executor sends openChallenge itself, logs it and starts
 * watching the estate for release. The heir's button stays as a fallback.
 *
 * The same checks as the button: only instances of Balcon's own module, the
 * same rate limit per estate, and the fee reserved against the sponsor's
 * daily cap (done by the chain adapter). Each missed deadline is opened at
 * most once: the transaction is recorded against that deadline, so a slow
 * read or a restart never sends it twice. If the owner checks in during the
 * claim period, the estate is Active again with a new deadline, and a later
 * miss is a new deadline.
 */
import { createHash } from "node:crypto";
import { AccountAddress } from "@concordium/web-sdk";
import { OPEN_MARGIN_MS, type EstateRef } from "./claims.js";
import type { EstateView } from "./contract.js";
import type { ActionEntry } from "./heirChat.js";

export interface AutoOpenDeps {
  /** Estates the agent looks after. */
  estates(): EstateRef[];
  /** True only for an instance of Balcon's deployed module. */
  isBalconEstate(estate: EstateRef): Promise<boolean>;
  readEstate(estate: EstateRef): Promise<EstateView>;
  /** The rate limit the heir's button uses, per estate. */
  limit(estate: EstateRef): boolean;
  /**
   * Balcon's executor account. When given, the agent decides and opens claims only for estates
   * it serves, as executor or as the named backup: once an owner moves the executor elsewhere,
   * Balcon stops spending fees on that estate and leaves its heirs to the new executor.
   */
  executor?: string;
  /** The agent's own openChallenge for this deadline, if it sent one. */
  opened(estate: EstateRef, deadline: number): string | undefined;
  /** Sends openChallenge from the executor (fee reserved against the daily cap) and waits for it to finalize. */
  open(estate: EstateRef): Promise<string>;
  record(estate: EstateRef, deadline: number, txHash: string): void;
  /** Starts watching the estate so attested valuables are released on time. */
  watch(estate: EstateRef): void;
  logAction(e: ActionEntry): void;
  log(line: string): void;
  now(): number;
  /**
   * The open-claims decision (openDecision.ts). observe runs on each Active
   * estate that is not overdue; decide runs once an estate is overdue and
   * may allow a bounded grace. Without it claims open by rule at once.
   */
  decider?: {
    observe(estate: EstateRef, view: EstateView): Promise<void>;
    decide(estate: EstateRef, view: EstateView, deadline: number): Promise<"open" | "grace">;
  };
}

export const AUTO_OPEN_EVERY_MS = 30_000;

const name = (e: EstateRef) => `<${e.index},${e.subindex}>`;

/** The SHA-256 the action log keeps for an opening: of the estate, the missed deadline and the transaction. */
export function openedHash(estate: EstateRef, deadline: number, txHash: string): string {
  return createHash("sha256").update(openedDetail(estate, deadline, txHash)).digest("hex");
}

/** The record openedHash hashes, published with the log row so anyone can tie the row to its transaction. */
export function openedDetail(estate: EstateRef, deadline: number, txHash: string): string {
  return JSON.stringify({ openClaims: name(estate), deadline, tx: txHash });
}

/** True when this account is the estate's executor or its named backup executor. */
export function servedBy(view: EstateView, account: string): boolean {
  if (AccountAddress.toBase58(view.executor) === account) return true;
  return !!view.backupExecutor && AccountAddress.toBase58(view.backupExecutor) === account;
}

/** One pass over every estate; returns what it opened. Never throws. */
export async function openOverdue(d: AutoOpenDeps): Promise<{ estate: EstateRef; txHash: string }[]> {
  const opened: { estate: EstateRef; txHash: string }[] = [];
  for (const estate of d.estates()) {
    try {
      if (!(await d.isBalconEstate(estate))) continue;
      const view = await d.readEstate(estate);
      if (view.status.kind !== "Active") continue;
      if (d.executor && !servedBy(view, d.executor)) continue;
      const deadline = view.lastCheckin.getTime() + Number(view.checkinIntervalMs);
      if (d.now() <= deadline + OPEN_MARGIN_MS) {
        await d.decider?.observe(estate, view);
        continue;
      }
      if (d.opened(estate, deadline)) continue;
      if (d.decider && (await d.decider.decide(estate, view, deadline + OPEN_MARGIN_MS)) === "grace") continue;
      if (!d.limit(estate)) continue;
      const txHash = await d.open(estate);
      d.record(estate, deadline, txHash);
      d.watch(estate);
      d.logAction({ estate, action: "open-claims", outputHash: openedHash(estate, deadline, txHash), detail: openedDetail(estate, deadline, txHash), wording: "rule", model: null, at: d.now() });
      d.log(`claims opened on ${name(estate)} after the check-in deadline passed: ${txHash}`);
      opened.push({ estate, txHash });
    } catch (e) {
      d.log(`opening claims on ${name(estate)} failed: ${(e as Error).message}`);
    }
  }
  return opened;
}

export interface PingDeps {
  estates(): EstateRef[];
  isBalconEstate(estate: EstateRef): Promise<boolean>;
  readEstate(estate: EstateRef): Promise<EstateView>;
  /** This backend's executor account, base58. */
  executor: string;
  /** Sends executorPing from the executor (fee reserved against the daily cap). */
  ping(estate: EstateRef): Promise<string>;
  log(line: string): void;
  now(): number;
}

/**
 * While claims are open on an estate it executes, the agent shows the contract
 * it is alive once every waiting period, so the owner's backup executor can
 * take over only if Balcon really stops (the contract allows it after four
 * waiting periods without a sign). Estates of the first module have no ping.
 */
export async function pingWhileOpen(d: PingDeps): Promise<{ estate: EstateRef; txHash: string }[]> {
  const sent: { estate: EstateRef; txHash: string }[] = [];
  for (const estate of d.estates()) {
    try {
      if (!(await d.isBalconEstate(estate))) continue;
      const view = await d.readEstate(estate);
      if (view.status.kind !== "Challenge" || view.executorSeen === undefined) continue;
      if (AccountAddress.toBase58(view.executor) !== d.executor) continue;
      // The ping only keeps a backup from taking over; with no backup named it would be a fee for nothing.
      if (!view.backupExecutor) continue;
      const last = Math.max(view.status.since.getTime(), view.executorSeen.getTime());
      if (d.now() - last < Number(view.challengePeriodMs)) continue;
      const txHash = await d.ping(estate);
      d.log(`executor ping on ${name(estate)}: ${txHash}`);
      sent.push({ estate, txHash });
    } catch (e) {
      d.log(`executor ping on ${name(estate)} failed: ${(e as Error).message}`);
    }
  }
  return sent;
}

/** The contract's rule: the backup may take over after this many waiting periods without a sign of life from the executor. */
export const TAKEOVER_PERIODS = 4;

export interface TakeOverDeps {
  estates(): EstateRef[];
  isBalconEstate(estate: EstateRef): Promise<boolean>;
  readEstate(estate: EstateRef): Promise<EstateView>;
  /** This backend's executor account, base58. */
  executor: string;
  /** Sends takeOver from this backend's account (fee reserved against the daily cap). */
  takeOver(estate: EstateRef): Promise<string>;
  /** Starts watching the estate so attested valuables are released on time. */
  watch(estate: EstateRef): void;
  logAction(e: ActionEntry): void;
  log(line: string): void;
  now(): number;
}

/** The SHA-256 the action log keeps for a takeover. */
export function takeOverHash(estate: EstateRef, quietSince: number, txHash: string): string {
  return createHash("sha256").update(takeOverDetail(estate, quietSince, txHash)).digest("hex");
}

/** The record takeOverHash hashes, published with the log row. */
export function takeOverDetail(estate: EstateRef, quietSince: number, txHash: string): string {
  return JSON.stringify({ takeOver: name(estate), quietSince, tx: txHash });
}

/**
 * The other side of the ping: when this backend is run by an owner's backup
 * executor (a notary, say) and holds the estate's escrowed salts, it takes
 * the executor's place once the contract allows it, then checks heirs' proofs
 * and confirms claims through the same pipeline Balcon uses.
 */
export async function takeOverWhenQuiet(d: TakeOverDeps): Promise<{ estate: EstateRef; txHash: string }[]> {
  const taken: { estate: EstateRef; txHash: string }[] = [];
  for (const estate of d.estates()) {
    try {
      if (!(await d.isBalconEstate(estate))) continue;
      const view = await d.readEstate(estate);
      if (view.status.kind !== "Challenge" || view.executorSeen === undefined || !view.backupExecutor) continue;
      if (AccountAddress.toBase58(view.backupExecutor) !== d.executor) continue;
      const quietSince = Math.max(view.status.since.getTime(), view.executorSeen.getTime());
      if (d.now() <= quietSince + TAKEOVER_PERIODS * Number(view.challengePeriodMs) + OPEN_MARGIN_MS) continue;
      const txHash = await d.takeOver(estate);
      d.watch(estate);
      d.logAction({ estate, action: "take-over", outputHash: takeOverHash(estate, quietSince, txHash), detail: takeOverDetail(estate, quietSince, txHash), wording: "rule", model: null, at: d.now() });
      d.log(`took over ${name(estate)} as backup executor after the executor went quiet: ${txHash}`);
      taken.push({ estate, txHash });
    } catch (e) {
      d.log(`take-over on ${name(estate)} failed: ${(e as Error).message}`);
    }
  }
  return taken;
}
