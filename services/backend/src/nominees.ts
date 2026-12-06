/**
 * Owner salt creation. The owner, logged in with a passkey, sends the heir's
 * document number once; the backend draws a fresh 32-byte salt, computes the
 * commitment, keeps the salt and attribute under that commitment, and returns
 * the commitment for the owner's wallet to put on-chain. The document number
 * itself is never stored or logged.
 */
import { randomBytes } from "node:crypto";
import { AccountAddress } from "@concordium/web-sdk";
import { z } from "zod";
import type { EstateRef, NomineeSecret } from "./claims.js";
import { COMMITTED_ATTRIBUTES, nomineeCommitment, normaliseValue } from "./commitment.js";

export const NomineeBody = z.object({ attribute: z.enum(COMMITTED_ATTRIBUTES), value: z.string().min(1).max(256) }).strict();

export type NomineeRefusal = "not-logged-in" | "not-owner" | "year-lapsed" | "empty-value" | "rate-limited" | "not-a-balcon-estate";

export interface NomineeDeps {
  /** Owner of a Balcon estate of our module, or undefined. */
  estateOwner(estate: EstateRef): Promise<AccountAddress.Type | undefined>;
  /** True while the owner account's paid year runs. */
  yearActive(owner: AccountAddress.Type): boolean;
  putSecret(estate: EstateRef, commitment: Uint8Array, secret: NomineeSecret): void;
  limit(key: string): boolean;
  randomSalt?: () => Uint8Array;
}

export async function createNominee(
  deps: NomineeDeps,
  sessionAccount: string | undefined,
  estate: EstateRef,
  body: z.infer<typeof NomineeBody>,
): Promise<{ ok: true; commitmentHex: string; normalised: string } | { ok: false; reason: NomineeRefusal }> {
  if (!sessionAccount) return { ok: false, reason: "not-logged-in" };
  const owner = await deps.estateOwner(estate);
  if (!owner) return { ok: false, reason: "not-a-balcon-estate" };
  if (!AccountAddress.equals(owner, AccountAddress.fromBase58(sessionAccount))) return { ok: false, reason: "not-owner" };
  if (!deps.yearActive(owner)) return { ok: false, reason: "year-lapsed" };
  const normalised = normaliseValue(body.value);
  if (normalised.length === 0) return { ok: false, reason: "empty-value" };
  if (!deps.limit(`nominee:${sessionAccount}`)) return { ok: false, reason: "rate-limited" };
  const salt = deps.randomSalt?.() ?? new Uint8Array(randomBytes(32));
  const commitment = nomineeCommitment(salt, body.attribute, body.value);
  deps.putSecret(estate, commitment, { salt, attribute: body.attribute });
  return { ok: true, commitmentHex: Buffer.from(commitment).toString("hex"), normalised };
}
