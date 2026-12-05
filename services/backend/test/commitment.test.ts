import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { nomineeCommitment, normaliseValue, sameHash, type CommittedAttribute } from "../src/commitment.js";

const salt = new Uint8Array(32).fill(5);
const VECTORS = JSON.parse(readFileSync(new URL("../../../spec/nominee-commitment-vectors.json", import.meta.url), "utf8")) as {
  vectors: { attribute: CommittedAttribute; input: string; normalised: string; saltHex: string; commitmentHex: string }[];
};

describe("nominee commitment", () => {
  it("matches every shared test vector", () => {
    expect(VECTORS.vectors.length).toBeGreaterThanOrEqual(8);
    for (const v of VECTORS.vectors) {
      expect(normaliseValue(v.input)).toBe(v.normalised);
      const got = nomineeCommitment(new Uint8Array(Buffer.from(v.saltHex, "hex")), v.attribute, v.input);
      expect(Buffer.from(got).toString("hex")).toBe(v.commitmentHex);
    }
  });

  it("matches the documented byte layout", () => {
    const len = (n: number) => Buffer.from([0, 0, n >> 8, n & 0xff]);
    const expected = createHash("sha256")
      .update("balcon:nominee:v1").update(len(32)).update(salt).update(len(7)).update("idDocNo")
      .update(len(8)).update("AB123456").digest();
    expect(Buffer.from(nomineeCommitment(salt, "idDocNo", "AB123456")).equals(expected)).toBe(true);
  });

  it("binds the attribute tag: same value under the other tag differs", () => {
    expect(sameHash(nomineeCommitment(salt, "idDocNo", "AB123456"), nomineeCommitment(salt, "nationalIdNo", "AB123456"))).toBe(false);
  });

  it("binds the salt", () => {
    expect(sameHash(nomineeCommitment(salt, "idDocNo", "X1"), nomineeCommitment(new Uint8Array(32).fill(6), "idDocNo", "X1"))).toBe(false);
  });

  it("strips only whitespace and dashes", () => {
    expect(normaliseValue(" ab-123 456 ")).toBe("AB123456");
    expect(normaliseValue("a.b/c_d'e")).toBe("A.B/C_D'E");
  });

  it("rejects a bad salt, an unknown attribute and an empty value", () => {
    expect(() => nomineeCommitment(new Uint8Array(31), "idDocNo", "A")).toThrow();
    expect(() => nomineeCommitment(salt, "firstName" as never, "A")).toThrow();
    expect(() => nomineeCommitment(salt, "idDocNo", " - ")).toThrow();
  });
});
