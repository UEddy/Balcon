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
}

export const AUTO_OPEN_EVERY_MS = 30_000;

const name = (e: EstateRef) => `<${e.index},${e.subindex}>`;

/** The SHA-256 the action log keeps for an opening: of the estate, the missed deadline and the transaction. */
export function openedHash(estate: EstateRef, deadline: number, txHash: string): string {
  return createHash("sha256").update(JSON.stringify({ openClaims: name(estate), deadline, tx: txHash })).digest("hex");
}

/** One pass over every estate; returns what it opened. Never throws. */
export async function openOverdue(d: AutoOpenDeps): Promise<{ estate: EstateRef; txHash: string }[]> {
  const opened: { estate: EstateRef; txHash: string }[] = [];
  for (const estate of d.estates()) {
    try {
      if (!(await d.isBalconEstate(estate))) continue;
      const view = await d.readEstate(estate);
      if (view.status.kind !== "Active") continue;
      const deadline = view.lastCheckin.getTime() + Number(view.checkinIntervalMs);
      if (d.now() <= deadline + OPEN_MARGIN_MS) continue;
      if (d.opened(estate, deadline)) continue;
      if (!d.limit(estate)) continue;
      const txHash = await d.open(estate);
      d.record(estate, deadline, txHash);
      d.watch(estate);
      d.logAction({ estate, action: "open-claims", outputHash: openedHash(estate, deadline, txHash), wording: "rule", model: null, at: d.now() });
      d.log(`claims opened on ${name(estate)} after the check-in deadline passed: ${txHash}`);
      opened.push({ estate, txHash });
    } catch (e) {
      d.log(`opening claims on ${name(estate)} failed: ${(e as Error).message}`);
    }
  }
  return opened;
}
