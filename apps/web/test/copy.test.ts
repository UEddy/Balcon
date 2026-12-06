import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { COPY, errorText } from "../src/copy";

function strings(v: unknown): string[] {
  if (typeof v === "string") return [v];
  if (typeof v === "function") return [String((v as (...a: unknown[]) => string)("X", 2, "1 CCD"))];
  if (v && typeof v === "object") return Object.values(v).flatMap(strings);
  return [];
}

describe("user-facing copy", () => {
  it("never says estate", () => {
    for (const s of strings(COPY)) expect(s).not.toMatch(/estate/i);
  });

  it("uses the agreed wording", () => {
    expect(COPY.yourValuables).toBe("Your valuables");
    expect(COPY.addValuable).toBe("Add a valuable");
    expect(COPY.heirTitle).toBe("Valuables left to you");
    expect(COPY.firstValuableHint).toBe("Anything that matters: gold, accounts, crypto, papers.");
  });

  it("maps error codes to text without estate", () => {
    for (const code of ["not-a-balcon-estate", "estate-not-in-challenge", "some-estate-thing", "payment-refused: daily-cap", "rate-limited"]) {
      expect(errorText(new Error(code))).not.toMatch(/estate/i);
    }
    expect(errorText(new Error("wallet closed"))).toBe("wallet closed");
  });

  it("shows the first-time hint only in the empty list", () => {
    const src = readFileSync(new URL("../src/owner/MapEditor.tsx", import.meta.url), "utf8");
    expect(src).toMatch(/items\.length === 0 \?[\s\S]*COPY\.firstValuableHint[\s\S]*\) : \(/);
  });

  it("screens have no literal estate text in JSX", () => {
    for (const f of ["owner/OwnerPage.tsx", "owner/MapEditor.tsx", "heir/HeirPage.tsx", "idtest/IdTestPage.tsx"]) {
      const src = readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");
      // Text between JSX tags (code such as generics is skipped).
      const jsxText = [...src.matchAll(/>([^<>{}();=]+)</g)].map((m) => m[1]!);
      for (const t of jsxText) expect(t).not.toMatch(/estate/i);
    }
  });
});
