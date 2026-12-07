/**
 * If they decline: what happens to a valuable when its heir says no.
 *
 * At setup the owner picks, per valuable, one of three:
 *  - a backup heir, identified like any heir by a commitment to their ID
 *    document number (salt kept here, never the number);
 *  - a charity: a Concordium account the owner enters, with a short label;
 *  - one of the owner's other heirs, by that heir's commitment.
 *
 * The choice is written as a canonical record holding only commitments, the
 * charity's account and label, and its SHA-256 is registered on-chain, so
 * anyone can later check that the fallback Balcon followed is the one the
 * owner set. The latest anchored record for a valuable's heir is in force.
 * The contract itself does not know about fallbacks: it trusts the executor
 * to follow this record, as it trusts it to check the heir's proof.
 */
import { createHash } from "node:crypto";
import { AccountAddress } from "@concordium/web-sdk";
import { z } from "zod";
import type { EstateRef } from "./claims.js";
import type { FallbackRow } from "./store.js";

const hex32 = z.string().regex(/^[0-9a-f]{64}$/);
const base58Account = z
  .string()
  .regex(/^[1-9A-HJ-NP-Za-km-z]{50}$/)
  .refine((a) => {
    try {
      AccountAddress.fromBase58(a);
      return true;
    } catch {
      return false;
    }
  });
/** A charity's label: plain words, shown to the owner and the heir. */
const label = z.string().trim().min(1).max(60).regex(/^[\p{L}\p{N} .,&'()-]+$/u);

export const FallbackChoice = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("backup"), commitmentHex: hex32 }).strict(),
  z.object({ kind: z.literal("charity"), account: base58Account, label }).strict(),
  z.object({ kind: z.literal("other-heir"), commitmentHex: hex32 }).strict(),
]);
export type FallbackChoice = z.infer<typeof FallbackChoice>;

export const FallbackBody = z.object({ itemCommitmentHex: hex32, choice: FallbackChoice }).strict();

export const FALLBACK_RECORD_VERSION = "balcon:fallback:v1";
export const DECLINE_RECORD_VERSION = "balcon:decline:v1";

/** The canonical record: fixed key order, no spaces. Its SHA-256 is what goes on-chain. */
export function fallbackRecord(estate: EstateRef, itemCommitmentHex: string, choice: FallbackChoice): string {
  const ifDeclined =
    choice.kind === "charity" ? { kind: "charity", account: choice.account, label: choice.label } : { kind: choice.kind, commitment: choice.commitmentHex };
  return JSON.stringify({ v: FALLBACK_RECORD_VERSION, contract: `${estate.index},${estate.subindex}`, heir: itemCommitmentHex, ifDeclined });
}

export const sha256hex = (s: string) => createHash("sha256").update(s).digest("hex");

/** Reads a stored record back into the choice it holds. */
export function parseFallbackRecord(record: string): FallbackChoice {
  const r = JSON.parse(record) as { v: string; ifDeclined: { kind: string; account?: string; label?: string; commitment?: string } };
  if (r.v !== FALLBACK_RECORD_VERSION) throw new Error("unknown fallback record");
  const d = r.ifDeclined;
  return FallbackChoice.parse(d.kind === "charity" ? { kind: "charity", account: d.account, label: d.label } : { kind: d.kind, commitmentHex: d.commitment });
}

/** The record of a decline: which valuable, which proof check, which fallback it follows. */
export function declineRecord(estate: EstateRef, itemId: number, itemCommitmentHex: string, proofCheckAnchorHex: string, fallbackRecordHash: string): string {
  return JSON.stringify({
    v: DECLINE_RECORD_VERSION,
    contract: `${estate.index},${estate.subindex}`,
    item: itemId,
    heir: itemCommitmentHex,
    proofCheck: proofCheckAnchorHex,
    fallback: fallbackRecordHash,
  });
}

export type FallbackRefusal = "not-logged-in" | "not-owner" | "not-a-balcon-estate" | "year-lapsed" | "unknown-heir" | "same-heir" | "charity-is-owner-or-executor" | "rate-limited";

export interface FallbackDeps {
  estateOwner(estate: EstateRef): Promise<AccountAddress.Type | undefined>;
  executor: AccountAddress.Type;
  yearActive(owner: AccountAddress.Type): boolean;
  /** True if this backend holds a salt for the commitment in this estate (an heir or backup heir the owner added). */
  knowsCommitment(estate: EstateRef, commitment: Uint8Array): boolean;
  putFallback(estate: EstateRef, itemCommitment: Uint8Array, record: string, recordHash: string, at: number): void;
  /** Starts anchoring the record; does not wait for it. */
  anchorSoon(recordHash: string): void;
  limit(key: string): boolean;
  now(): number;
}

const bytes = (hex: string) => new Uint8Array(Buffer.from(hex, "hex"));

/** The owner sets or changes what happens if one heir declines. */
export async function setFallback(
  deps: FallbackDeps,
  sessionAccount: string | undefined,
  estate: EstateRef,
  body: z.infer<typeof FallbackBody>,
): Promise<{ ok: true; recordHash: string; record: string } | { ok: false; reason: FallbackRefusal }> {
  if (!sessionAccount) return { ok: false, reason: "not-logged-in" };
  const owner = await deps.estateOwner(estate);
  if (!owner) return { ok: false, reason: "not-a-balcon-estate" };
  if (!AccountAddress.equals(owner, AccountAddress.fromBase58(sessionAccount))) return { ok: false, reason: "not-owner" };
  if (!deps.yearActive(owner)) return { ok: false, reason: "year-lapsed" };
  if (!deps.knowsCommitment(estate, bytes(body.itemCommitmentHex))) return { ok: false, reason: "unknown-heir" };
  const c = body.choice;
  if (c.kind === "charity") {
    const charity = AccountAddress.fromBase58(c.account);
    if (AccountAddress.equals(charity, owner) || AccountAddress.equals(charity, deps.executor)) return { ok: false, reason: "charity-is-owner-or-executor" };
  } else {
    if (c.commitmentHex === body.itemCommitmentHex) return { ok: false, reason: "same-heir" };
    if (!deps.knowsCommitment(estate, bytes(c.commitmentHex))) return { ok: false, reason: "unknown-heir" };
  }
  if (!deps.limit(`fallback:${sessionAccount}`)) return { ok: false, reason: "rate-limited" };
  const record = fallbackRecord(estate, body.itemCommitmentHex, c);
  const recordHash = sha256hex(record);
  deps.putFallback(estate, bytes(body.itemCommitmentHex), record, recordHash, deps.now());
  deps.anchorSoon(recordHash);
  return { ok: true, recordHash, record };
}

/** What the public list shows: enough to recompute each hash and find it on-chain. */
export function fallbackJson(rows: FallbackRow[]) {
  return rows.map((r) => ({ heir: Buffer.from(r.itemCommitment).toString("hex"), record: r.record, recordHash: r.recordHash, anchorTx: r.anchorTx ?? null }));
}

/** The choice in force from a stored row: only once it is anchored on-chain. */
export function inForce(row: FallbackRow | undefined): { choice: FallbackChoice; recordHash: string } | undefined {
  if (!row || !row.anchorTx) return undefined;
  return { choice: parseFallbackRecord(row.record), recordHash: row.recordHash };
}

export interface FallbackStore {
  fallback(estate: EstateRef, itemCommitment: Uint8Array): FallbackRow | undefined;
  fallbackByHash(recordHash: string): FallbackRow | undefined;
  decline(estate: EstateRef, itemId: number): { fallbackRecordHash: string } | undefined;
  putDecline(estate: EstateRef, itemId: number, fallbackRecordHash: string, declineTx: string, at: number): boolean;
  unanchoredFallbacks(): { recordHash: string }[];
  setFallbackAnchor(recordHash: string, anchorTx: string): void;
}

/** Declines read from the store: a decline always follows the record it was made under, even if the owner changes the choice later. */
export function storeDeclines(store: FallbackStore) {
  return {
    fallback: (estate: EstateRef, itemCommitment: Uint8Array) => inForce(store.fallback(estate, itemCommitment)),
    declined: (estate: EstateRef, itemId: number) => {
      const d = store.decline(estate, itemId);
      const row = d && store.fallbackByHash(d.fallbackRecordHash);
      return row ? { choice: parseFallbackRecord(row.record) } : undefined;
    },
    putDecline: (estate: EstateRef, itemId: number, hash: string, tx: string, at: number) => store.putDecline(estate, itemId, hash, tx, at),
  };
}

/** Registers every choice not yet on-chain. Never throws; returns how many it anchored. */
export async function anchorFallbacks(d: { store: FallbackStore; anchor(hash: Uint8Array): Promise<string>; log(line: string): void }): Promise<number> {
  let n = 0;
  for (const { recordHash } of d.store.unanchoredFallbacks()) {
    try {
      const tx = await d.anchor(bytes(recordHash));
      d.store.setFallbackAnchor(recordHash, tx);
      d.log(`fallback choice ${recordHash} anchored: ${tx}`);
      n += 1;
    } catch (e) {
      d.log(`anchoring fallback choice ${recordHash} failed: ${(e as Error).message}`);
      break;
    }
  }
  return n;
}

/** How often choices not yet on-chain are retried. */
export const FALLBACK_ANCHOR_EVERY_MS = 60_000;
