import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { nomineeCommitment, normaliseValue, sameHash } from "../src/commitment.js";

const salt = new Uint8Array(32).fill(5);

describe("nominee commitment", () => {
  it("matches the documented byte layout", () => {
    const expected = createHash("sha256")
      .update("balcon:nominee:v1").update(salt).update(Buffer.from([7])).update("idDocNo")
      .update(Buffer.from([8, 0])).update("AB123456").digest();
    expect(Buffer.from(nomineeCommitment(salt, "idDocNo", "AB123456")).equals(expected)).toBe(true);
  });

  it("binds the attribute tag: same value under the other tag differs", () => {
    expect(sameHash(nomineeCommitment(salt, "idDocNo", "AB123456"), nomineeCommitment(salt, "nationalIdNo", "AB123456"))).toBe(false);
  });

  it("binds the salt", () => {
    expect(sameHash(nomineeCommitment(salt, "idDocNo", "X1"), nomineeCommitment(new Uint8Array(32).fill(6), "idDocNo", "X1"))).toBe(false);
  });

  it("normalises spacing, dashes and case the same way on both sides", () => {
    expect(normaliseValue(" ab-123 456 ")).toBe("AB123456");
    expect(sameHash(nomineeCommitment(salt, "idDocNo", "ab 123\u2013456"), nomineeCommitment(salt, "idDocNo", "AB123456"))).toBe(true);
  });

  it("rejects a bad salt, an unknown attribute and an empty value", () => {
    expect(() => nomineeCommitment(new Uint8Array(31), "idDocNo", "A")).toThrow();
    expect(() => nomineeCommitment(salt, "firstName" as never, "A")).toThrow();
    expect(() => nomineeCommitment(salt, "idDocNo", " - ")).toThrow();
  });
});
