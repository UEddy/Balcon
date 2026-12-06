import { describe, expect, it } from "vitest";
import { formatCcd, parseCcd } from "../src/estate/ccd";

describe("CCD amounts", () => {
  it("parses whole and decimal amounts exactly", () => {
    expect(parseCcd("12")).toBe(12_000_000n);
    expect(parseCcd(" 0.000001 ")).toBe(1n);
    expect(parseCcd("1.5")).toBe(1_500_000n);
    expect(formatCcd(1_500_000n)).toBe("1.5 CCD");
    expect(formatCcd("5000000")).toBe("5 CCD");
  });
  it("refuses anything else", () => {
    for (const bad of ["", "-1", "1.0000001", "1,5", "1e6", "abc"]) expect(() => parseCcd(bad)).toThrow();
  });
});
