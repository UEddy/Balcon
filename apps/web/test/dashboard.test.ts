import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CHECKIN_PRESETS, DEFAULT_ONE_TAP, DurationError, WAITING_PRESETS, choiceMs, presetsFor, validOneTap } from "../src/owner/durations";
import { parseRoute, routePath } from "../src/owner/routes";
import { commitPending, keepPending, type Commit, type DraftItem, type RawItem } from "../src/owner/MapEditor";
import { COPY } from "../src/copy";

const raw = (label: string, fallback: RawItem["fallback"] = { kind: "none" }): RawItem => ({
  label,
  kind: "Ccd",
  amountMicroCcd: 1_000_000n,
  attribute: "idDocNo",
  value: "ab 1",
  normalised: "AB1",
  note: "",
  fallback,
});

describe("owner dashboard addresses", () => {
  it("gives each view and each setup step its own address", () => {
    for (const view of ["valuables", "checkin", "heirs", "payments", "settings"] as const) {
      expect(parseRoute(routePath({ kind: "view", view }))).toEqual({ kind: "view", view });
    }
    for (const step of ["payment", "timing", "valuables", "review"] as const) {
      expect(parseRoute(routePath({ kind: "setup", step }))).toEqual({ kind: "setup", step });
    }
    expect(parseRoute("/app")).toEqual({ kind: "home" });
    expect(parseRoute("/app/")).toEqual({ kind: "home" });
    expect(parseRoute("/app/setup")).toEqual({ kind: "setup", step: "payment" });
    expect(parseRoute("/app/nothing")).toEqual({ kind: "home" });
  });
});

describe("setup durations", () => {
  it("offers the demo presets on testnet only", () => {
    expect(presetsFor(CHECKIN_PRESETS, "testnet").map((p) => p.id)).toEqual(["month", "quarter", "half", "demo"]);
    expect(presetsFor(CHECKIN_PRESETS, "mainnet").map((p) => p.id)).toEqual(["month", "quarter", "half"]);
    expect(presetsFor(WAITING_PRESETS, undefined).some((p) => p.demo)).toBe(false);
  });

  it("turns choices into milliseconds", () => {
    expect(choiceMs({ kind: "preset", id: "demo" }, CHECKIN_PRESETS)).toBe(180_000n);
    expect(choiceMs({ kind: "preset", id: "demo" }, WAITING_PRESETS)).toBe(120_000n);
    expect(choiceMs({ kind: "preset", id: "quarter" }, CHECKIN_PRESETS)).toBe(90n * 86_400_000n);
    expect(choiceMs({ kind: "custom", value: "5", unit: "hours" }, CHECKIN_PRESETS)).toBe(5n * 3_600_000n);
    for (const value of ["", "0", "1.5", "abc", "1234567"]) expect(() => choiceMs({ kind: "custom", value, unit: "days" }, CHECKIN_PRESETS)).toThrow(DurationError);
    expect(() => choiceMs({ kind: "preset", id: "demo" }, presetsFor(CHECKIN_PRESETS, "mainnet"))).toThrow(DurationError);
  });

  it("keeps the one-tap default inside the contract's range", () => {
    expect(validOneTap(DEFAULT_ONE_TAP)).toBe(true);
    expect(validOneTap(0)).toBe(false);
    expect(validOneTap(13)).toBe(false);
  });
});

describe("valuables added before the set exists", () => {
  it("sends nothing while kept, then commits in order and points a fallback at the other heir's real commitment", async () => {
    const first = await keepPending(raw("Savings"), []);
    const second = await keepPending(raw("Papers", { kind: "other-heir", ref: first.commitmentHex }), [first]);
    expect(first.raw).toBeDefined();
    expect(second.fallbackSummary).toBe(COPY.ifDeclined.summary["other-heir"]("Savings"));

    const sent: RawItem[] = [];
    let n = 0;
    const commit: Commit = async (r) => {
      sent.push(r);
      n += 1;
      return { label: r.label, kind: r.kind, amountMicroCcd: r.amountMicroCcd, attribute: r.attribute, normalised: r.normalised, commitmentHex: String(n).repeat(64), sealedHashHex: "00".repeat(32) };
    };
    const progress: DraftItem[][] = [];
    const done = await commitPending([first, second], commit, (l) => progress.push(l));
    expect(done.map((i) => i.commitmentHex)).toEqual(["1".repeat(64), "2".repeat(64)]);
    expect(done.every((i) => !i.raw)).toBe(true);
    expect(sent[1]!.fallback).toEqual({ kind: "other-heir", ref: "1".repeat(64) });
    expect(progress).toHaveLength(2);
  });

  it("does not send an item twice when a retry follows a failure", async () => {
    const a = await keepPending(raw("A"), []);
    const b = await keepPending(raw("B"), [a]);
    let calls = 0;
    let kept: DraftItem[] = [];
    const flaky: Commit = async (r) => {
      calls += 1;
      if (r.label === "B" && calls === 2) throw new Error("down");
      return { ...(await keepPending(r, [])), raw: undefined, commitmentHex: r.label.repeat(64) };
    };
    await expect(commitPending([a, b], flaky, (l) => (kept = l))).rejects.toThrow("down");
    const done = await commitPending(kept, flaky, () => {});
    expect(calls).toBe(3);
    expect(done.map((i) => i.commitmentHex)).toEqual(["A".repeat(64), "B".repeat(64)]);
  });
});

describe("dashboard wording", () => {
  it("keeps the asked-for phrases", () => {
    expect(COPY.appNav.valuablesEmpty).toBe("No valuables yet. Add your first one.");
    expect(COPY.setup.timing.oneTap).toBe("One-tap check-ins before your wallet is needed");
    expect(COPY.setup.review.create).toBe("Create");
    expect(COPY.setup.timing.checkinPresets).toMatchObject({ month: "Every month", quarter: "Every 3 months", half: "Every 6 months", demo: "Demo: 3 minutes" });
    expect(COPY.setup.timing.waitingPresets.demo).toBe("Demo: 2 minutes");
  });

  it("shows owners no executor and no full address outside Settings", () => {
    const page = readFileSync(new URL("../src/owner/OwnerPage.tsx", import.meta.url), "utf8");
    expect(page).not.toMatch(/executor/i);
    // The address appears once as text, in short form, in the Settings view.
    expect(page.match(/>\s*\{state\.account \? shortAddress\(state\.account\)/g)).toHaveLength(1);
    expect(page.indexOf("shortAddress(state.account)")).toBeGreaterThan(page.indexOf('case "settings":'));
  });
});
