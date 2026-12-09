import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { COPY, errorText } from "../src/copy";
import { CLAIM_LINK_PARAMS, claimLinkPath } from "../src/heir/claimLink";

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

  it("keeps estate out of claim link query parameters", () => {
    for (const name of Object.values(CLAIM_LINK_PARAMS)) expect(name).not.toMatch(/estate/i);
    expect(claimLinkPath({ index: "7001", subindex: "0" }, 0)).not.toMatch(/estate/i);
  });

  it("uses the agreed wording", () => {
    expect(COPY.yourValuables).toBe("Your valuables");
    expect(COPY.addValuable).toBe("Add a valuable");
    expect(COPY.heirTitle).toBe("Valuables left to you");
    expect(COPY.status["Challenge"]).toBe("Check-ins have stopped. Heirs can now claim.");
    expect(COPY.heirNumber).toBe("Your claim number");
    expect(COPY.heirNumberHelp).toBe("The person who named you, or their family, can give you this number.");
    expect(COPY.landing.pricing.title).toBe("Two small fees. Never a percentage.");
    expect(COPY.heirFlow.find).toBe("Find your valuables");
    expect(COPY.heirFlow.prove).toBe("Prove it's you");
    expect(COPY.valuableOf(1, 3)).toBe("Valuable 1 of 3");
    expect(COPY.challengePeriod).toBe("Waiting period");
    expect(COPY.challengePeriodHelp).toBe("Heirs receive nothing until this has passed.");
    expect(COPY.firstValuableHint).toBe("Anything that matters: gold, accounts, crypto, papers.");
    expect(COPY.landing.before.title).toBe("Most of what we own lives in our heads.");
    expect(COPY.landing.before.body).toBe(
      "Which bank, which drawer, which app, which password. When we're gone, that knowledge goes with us, unless we write it down for someone.",
    );
  });

  it("never uses the map metaphor, and heirs never read executor", () => {
    const all = (v: unknown): string[] =>
      typeof v === "string" ? [v] : typeof v === "function" ? [] : v && typeof v === "object" ? Object.values(v).flatMap(all) : [];
    for (const t of all(COPY)) expect(t).not.toMatch(/\bmaps?\b|treasure|maze/i);
    for (const t of all([COPY.heirIntro, COPY.heirNumberHelp, COPY.heirFlow, COPY.heirSteps, COPY.guide, COPY.cwallet, COPY.paperwork]))
      expect(t).not.toMatch(/executor/i);
  });

  it("maps error codes to text without estate", () => {
    for (const code of ["not-a-balcon-estate", "estate-not-in-challenge", "some-estate-thing", "payment-refused: daily-cap", "rate-limited"]) {
      expect(errorText(new Error(code))).not.toMatch(/estate/i);
    }
    expect(errorText(new Error("wallet closed"))).toBe("wallet closed");
  });

  it("never shows the server's one-word error codes as they are", () => {
    for (const code of ["internal", "unexpected-answer"]) expect(errorText(new Error(code))).not.toBe(code);
  });

  it("explains a refused heir proof and never shows a bare code", () => {
    expect(errorText(new Error("identity-credential"))).toBe(
      "The Concordium ID app proves your identity but not an account to receive into. Use Prove with Concordium Wallet, with an account opened from the same identity.",
    );
    for (const code of ["proof-invalid", "credential-expired", "statement-mismatch", "anchor-not-found", "need-one-account-credential", "some-new-code", "some-new-code: detail"]) {
      const t = errorText(new Error(code));
      expect(t).not.toContain(code);
      expect(t).not.toMatch(/^[a-z0-9]+(-[a-z0-9]+)+/);
    }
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

  it("index.html applies the saved theme under the key the toggle writes", () => {
    const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
    const theme = readFileSync(new URL("../src/ui/theme.ts", import.meta.url), "utf8");
    expect(html).toContain('localStorage.getItem("balcon-theme")');
    expect(theme).toContain('const KEY = "balcon-theme";');
  });
});

describe("heir proof paths", () => {
  it("offers only the Concordium Wallet, which every heir path needs, and says why not the ID app", () => {
    const src = readFileSync(new URL("../src/heir/HeirPage.tsx", import.meta.url), "utf8");
    // Claims, declines, lookups, ready checks and reopening all need an account credential, which the ID app does not give.
    expect(src).not.toContain('wallet.connect("idapp")');
    expect(src).toContain("COPY.idAppNote");
    expect(src).toContain('wallet.connect("cwallet")');
    expect(src).toContain("COPY.proveWithWallet");
    expect(src).toMatch(/state\.kind === "idapp" \|\| state\.kind === "cwallet"/);
  });
});

describe("judges page evidence", () => {
  it("has one list of run steps per Concordium component, each naming a recorded step", async () => {
    const { COMPONENT_RUN, RUN } = await import("../src/judges/run");
    expect(COMPONENT_RUN).toHaveLength(COPY.judges.components.length);
    const names = COPY.judges.components.map(([name]) => name);
    const recorded = new Set(RUN.map((r) => r.ref));
    expect(COMPONENT_RUN[names.indexOf("Sponsored transactions")]).toEqual(["R4", "R5"]);
    expect(COMPONENT_RUN[names.indexOf("register_data")]).toEqual(["R9b", "R31", "R32", "R43"]);
    expect(COMPONENT_RUN[names.indexOf("x402 payments in CCD with a memo")]).toEqual(["R2", "R21"]);
    expect(COMPONENT_RUN[names.indexOf("Agent Registry (CIS-8004) and Agent Card")]).toEqual(["R19", "R20", "R21"]);
    for (const refs of COMPONENT_RUN) for (const r of refs) expect(recorded.has(r)).toBe(true);
  });
});
