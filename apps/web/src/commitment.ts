/**
 * Nominee commitment, browser side. Same rules and byte layout as the
 * backend (services/backend/src/commitment.ts), checked against the same
 * vectors in spec/nominee-commitment-vectors.json. The owner screen shows
 * normaliseValue's result back for confirmation before any commitment.
 */
export const COMMITTED_ATTRIBUTES = ["idDocNo", "nationalIdNo"] as const;
export type CommittedAttribute = (typeof COMMITTED_ATTRIBUTES)[number];

/** Unicode White_Space, Unicode Dash and U+00AD soft hyphen. */
const STRIPPED = /[\p{White_Space}\p{Dash}­]/gu;

/** Unicode NFKC, then remove whitespace and hyphens or dashes, then uppercase. Nothing else is stripped. */
export function normaliseValue(value: string): string {
  return value.normalize("NFKC").replace(STRIPPED, "").toUpperCase();
}

const DOMAIN = new TextEncoder().encode("balcon:nominee:v1");

export async function nomineeCommitment(salt: Uint8Array, tag: CommittedAttribute, value: string): Promise<Uint8Array> {
  if (salt.length !== 32) throw new Error("salt must be 32 bytes");
  if (!COMMITTED_ATTRIBUTES.includes(tag)) throw new Error("unsupported attribute");
  const v = new TextEncoder().encode(normaliseValue(value));
  if (v.length === 0) throw new Error("empty value");
  if (v.length > 1024) throw new Error("value too long");
  const parts = [salt, new TextEncoder().encode(tag), v];
  const out = new Uint8Array(DOMAIN.length + parts.reduce((n, p) => n + 4 + p.length, 0));
  const view = new DataView(out.buffer);
  out.set(DOMAIN, 0);
  let at = DOMAIN.length;
  for (const p of parts) {
    view.setUint32(at, p.length, false);
    out.set(p, at + 4);
    at += 4 + p.length;
  }
  return new Uint8Array(await crypto.subtle.digest("SHA-256", out));
}
