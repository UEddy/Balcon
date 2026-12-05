/**
 * Nominee commitment: SHA-256 over a random 32-byte salt, the attribute tag
 * and the attribute value. Only the hash goes on-chain; the salt stays with
 * the executor backend, because document numbers are short and guessable.
 *
 * Byte layout (every field length-prefixed, so no two inputs share bytes):
 *   "balcon:nominee:v1" || salt (32) || u8 tag length || tag (ASCII)
 *   || u16 LE value length || value (UTF-8, normalised)
 */
import { createHash, timingSafeEqual } from "node:crypto";

export const COMMITTED_ATTRIBUTES = ["idDocNo", "nationalIdNo"] as const;
export type CommittedAttribute = (typeof COMMITTED_ATTRIBUTES)[number];

const DOMAIN = new TextEncoder().encode("balcon:nominee:v1");

/**
 * Document numbers are typed by the owner and issued by the identity provider,
 * so spacing, dashes and letter case can differ. Both sides are normalised the
 * same way before hashing.
 */
export function normaliseValue(value: string): string {
  return value.normalize("NFKC").replace(/[\s\-\u2010-\u2015\u2212]/gu, "").toUpperCase();
}

export function nomineeCommitment(salt: Uint8Array, tag: CommittedAttribute, value: string): Uint8Array {
  if (salt.length !== 32) throw new Error("salt must be 32 bytes");
  if (!COMMITTED_ATTRIBUTES.includes(tag)) throw new Error("unsupported attribute");
  const v = new TextEncoder().encode(normaliseValue(value));
  if (v.length === 0) throw new Error("empty value");
  if (v.length > 0xffff) throw new Error("value too long");
  const t = new TextEncoder().encode(tag);
  const len = new Uint8Array([v.length & 0xff, v.length >> 8]);
  return new Uint8Array(
    createHash("sha256").update(DOMAIN).update(salt).update(new Uint8Array([t.length])).update(t).update(len).update(v).digest(),
  );
}

export function sameHash(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && timingSafeEqual(a, b);
}
