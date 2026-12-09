/**
 * Nominee commitment: SHA-256 over a random 32-byte salt, the attribute tag
 * and the attribute value. Only the hash goes on-chain; the salt stays with
 * the executor backend, because document numbers are short and guessable.
 *
 * Byte layout (docs/contract.md, "Heir commitment"):
 *   ASCII "balcon:nominee:v1"
 *   || u32 BE salt length || salt
 *   || u32 BE tag length || tag (ASCII)
 *   || u32 BE value length || value (UTF-8 of the normalised value)
 *
 * The web app has the same functions (apps/web/src/commitment.ts). Both are
 * checked against spec/nominee-commitment-vectors.json.
 */
import { createHash, timingSafeEqual } from "node:crypto";

export const COMMITTED_ATTRIBUTES = ["idDocNo", "nationalIdNo"] as const;
export type CommittedAttribute = (typeof COMMITTED_ATTRIBUTES)[number];

const DOMAIN = new TextEncoder().encode("balcon:nominee:v1");

/**
 * Whitespace (Unicode White_Space) and every hyphen or dash: Unicode Dash,
 * which covers U+002D, U+2010 to U+2015, U+2212, U+FE63, U+FF0D and the
 * rest, plus U+00AD soft hyphen.
 */
const STRIPPED = /[\p{White_Space}\p{Dash}­]/gu;

/**
 * Applied identically to the owner's input and the revealed attribute:
 * Unicode NFKC, then remove whitespace and hyphens or dashes, then uppercase.
 * Nothing else is stripped.
 */
export function normaliseValue(value: string): string {
  return value.normalize("NFKC").replace(STRIPPED, "").toUpperCase();
}

const u32be = (n: number) => {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n, false);
  return b;
};

export function nomineeCommitment(salt: Uint8Array, tag: CommittedAttribute, value: string): Uint8Array {
  if (salt.length !== 32) throw new Error("salt must be 32 bytes");
  if (!COMMITTED_ATTRIBUTES.includes(tag)) throw new Error("unsupported attribute");
  const v = new TextEncoder().encode(normaliseValue(value));
  if (v.length === 0) throw new Error("empty value");
  if (v.length > 1024) throw new Error("value too long");
  const t = new TextEncoder().encode(tag);
  const hash = createHash("sha256").update(DOMAIN);
  for (const part of [salt, t, v]) hash.update(u32be(part.length)).update(part);
  return new Uint8Array(hash.digest());
}

export function sameHash(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && timingSafeEqual(a, b);
}
