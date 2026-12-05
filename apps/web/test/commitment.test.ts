import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { nomineeCommitment, normaliseValue, type CommittedAttribute } from "../src/commitment";

const VECTORS = JSON.parse(readFileSync(new URL("../../../spec/nominee-commitment-vectors.json", import.meta.url), "utf8")) as {
  vectors: { attribute: CommittedAttribute; input: string; normalised: string; saltHex: string; commitmentHex: string }[];
};
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const fromHex = (h: string) => new Uint8Array(h.match(/../g)!.map((x) => parseInt(x, 16)));

describe("nominee commitment (web)", () => {
  it("matches every shared test vector", async () => {
    expect(VECTORS.vectors.length).toBeGreaterThanOrEqual(8);
    for (const v of VECTORS.vectors) {
      expect(normaliseValue(v.input)).toBe(v.normalised);
      expect(hex(await nomineeCommitment(fromHex(v.saltHex), v.attribute, v.input))).toBe(v.commitmentHex);
    }
  });

  it("refuses a bad salt and an empty value", async () => {
    await expect(nomineeCommitment(new Uint8Array(31), "idDocNo", "A")).rejects.toThrow();
    await expect(nomineeCommitment(new Uint8Array(32), "idDocNo", "\u2013 ")).rejects.toThrow();
  });
});
