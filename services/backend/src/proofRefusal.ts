/**
 * Why the SDK's presentation check refused a proof, as a reason the heir page
 * can explain. The messages matched here are the ones
 * VerificationAuditRecordV1.createChecked returns in @concordium/web-sdk 12.1.0
 * (lib/esm/wasm/VerifiablePresentationV1/audit-record.js and request.js).
 */
export type ProofRefusal = "identity-credential" | "credential-expired" | "statement-mismatch" | "anchor-not-found" | "proof-invalid";

export function proofRefusal(verifierError: string): ProofRefusal {
  // Our request asks for an account credential; the Concordium ID app answers with an identity credential.
  if (/does not include "identity" source/.test(verifierError)) return "identity-credential";
  if (/credentials? included in the presentation is not active/.test(verifierError)) return "credential-expired";
  if (/Mismatch|does not match account claims|does not include "account" source|not found among the chosen attributes/.test(verifierError)) return "statement-mismatch";
  if (/anchor/i.test(verifierError)) return "anchor-not-found";
  return "proof-invalid";
}

/**
 * The verifier's message, safe to log: anything that could be a value (a
 * token holding a digit, or any long token) is replaced, and it is capped.
 * The SDK's messages name attribute tags and counts, never values, but the
 * log must not depend on that.
 */
export function safeDetail(verifierError: string): string {
  return verifierError
    .replace(/[A-Za-z0-9+/=_:.-]*\d[A-Za-z0-9+/=_:.-]*/g, (t) => (t.length >= 4 ? "[value]" : t))
    .replace(/[A-Za-z0-9+/=_-]{25,}/g, "[value]")
    .replace(/\s+/g, " ")
    .slice(0, 200);
}
