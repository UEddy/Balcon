import { describe, expect, it } from "vitest";
import { proofRefusal, safeDetail } from "../src/proofRefusal.js";

// The messages are the ones @concordium/web-sdk 12.1.0 returns from VerificationAuditRecordV1.createChecked.
describe("proof refusal reasons", () => {
  it("names the ID app's identity credential", () => {
    expect(proofRefusal('Request statement does not include "identity" source')).toBe("identity-credential");
  });

  it("names an expired or inactive credential", () => {
    expect(proofRefusal("One or more credentials included in the presentation is not active.")).toBe("credential-expired");
  });

  it("names a statement that does not match the request", () => {
    for (const m of [
      "Mismatch found when comparing atomic statements for verification/presentation request.",
      "Mismatch in number of atomic statements for statement/claim",
      "Mismatch in number of statements/claims: 1 request statements found, 2 presentation claims found",
      'Request statement does not include "account" source',
      "Request statement of type identity does not match account claims",
    ])
      expect(proofRefusal(m)).toBe("statement-mismatch");
  });

  it("names a request anchor that is not found", () => {
    for (const m of [
      "Verification request anchor not finalized",
      "Request anchor hash verification failed.",
      "No outcome found in committed transaction outcomes that satisfies all anchor verification conditions.",
    ])
      expect(proofRefusal(m)).toBe("anchor-not-found");
  });

  it("falls back to proof-invalid", () => {
    expect(proofRefusal("unreadable presentation: Unexpected token")).toBe("proof-invalid");
  });

  it("keeps the verifier's words and redacts anything that could be a value", () => {
    expect(safeDetail('Request statement does not include "identity" source')).toBe('Request statement does not include "identity" source');
    const d = safeDetail(`claim for AB123456 with credential ${"ab".repeat(48)} failed`);
    expect(d).not.toContain("AB123456");
    expect(d).not.toContain("abab");
    expect(safeDetail("x".repeat(500)).length).toBeLessThanOrEqual(200);
  });
});
