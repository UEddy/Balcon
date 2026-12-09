import { describe, expect, it } from "vitest";
import { AccountAddress } from "@concordium/web-sdk";
import { openOverdue } from "../src/autoOpen.js";
import { OPEN_MARGIN_MS, type EstateRef } from "../src/claims.js";
import type { EstateView } from "../src/contract.js";
import { OpenClaimsInput, requestBody, type OpenClaimsOutput } from "../src/groq.js";
import type { ActionEntry } from "../src/heirChat.js";
import { MAX_GRACE_FRACTION, OpenDecider, ruleOpenDecision } from "../src/openDecision.js";
import { Store } from "../src/store.js";

const addr = (n: number) => AccountAddress.fromBuffer(new Uint8Array(32).fill(n).buffer);
const E: EstateRef = { index: 9100n, subindex: 0n };
const INTERVAL = 40 * 60_000;
const CHECKIN = Date.UTC(2026, 11, 9, 10);
const DEADLINE = CHECKIN + INTERVAL;
const MAX_GRACE = INTERVAL * MAX_GRACE_FRACTION;

const view = (): EstateView => ({
  owner: addr(1),
  executor: addr(2),
  checkinIntervalMs: BigInt(INTERVAL),
  challengePeriodMs: 120_000n,
  lastCheckin: new Date(CHECKIN),
  status: { kind: "Active" },
  items: [],
  heartbeatKey: undefined,
  heartbeatNonce: 0n,
  heartbeatStreak: 0,
  maxHeartbeatStreak: 2,
});

function harness(o: { nonce?: () => bigint; model?: (i: OpenClaimsInput) => Promise<OpenClaimsOutput>; telegram?: boolean; store?: Store } = {}) {
  let now = CHECKIN + 60_000;
  const actions: ActionEntry[] = [];
  const inputs: OpenClaimsInput[] = [];
  const store = o.store ?? new Store(":memory:");
  const decider = new OpenDecider({
    ownerNonce: async () => (o.nonce ? o.nonce() : 5n),
    ownerOnTelegram: () => o.telegram ?? false,
    ...(o.model ? { model: { name: "m", openClaims: async (i: OpenClaimsInput) => (inputs.push(i), o.model!(i)) } } : {}),
    logAction: (e) => actions.push(e),
    log: () => {},
    now: () => now,
    loadMemory: (e) => store.openMemory(e),
    saveMemory: (e, m) => store.setOpenMemory(e, m),
  });
  return { decider, actions, inputs, store, at: (t: number) => (now = t) };
}

describe("the agent decides when to open claims, within a bounded grace", () => {
  it("rule: grace only when the owner signed on-chain since checking in and grace is left", () => {
    const base = { task: "open-claims" as const, intervalMinutes: 40, minutesOverdue: 1, graceMinutesLeft: 9, ownerWarnedOnTelegram: true, graceLooksSoFar: 0, pastCheckinFractions: [] };
    expect(ruleOpenDecision({ ...base, ownerSignedOnChainSinceCheckin: true }).action).toBe("grace");
    expect(ruleOpenDecision({ ...base, ownerSignedOnChainSinceCheckin: false }).action).toBe("open");
    expect(ruleOpenDecision({ ...base, ownerSignedOnChainSinceCheckin: null }).action).toBe("open");
    expect(ruleOpenDecision({ ...base, ownerSignedOnChainSinceCheckin: true, graceMinutesLeft: 0 }).action).toBe("open");
  });

  it("an owner active on-chain gets grace, logged with its record; past the most grace claims open whatever the model says", async () => {
    let nonce = 5n;
    const h = harness({ nonce: () => nonce, model: async () => ({ action: "grace", reason: "The owner is active on-chain." }), telegram: true });
    await h.decider.observe(E, view()); // baseline at nonce 5
    nonce = 7n; // the owner signed two transactions since
    h.at(DEADLINE + 60_000);
    expect(await h.decider.decide(E, view(), DEADLINE)).toBe("grace");
    expect(h.inputs[0]).toEqual({ task: "open-claims", intervalMinutes: 40, minutesOverdue: 1, graceMinutesLeft: 9, ownerSignedOnChainSinceCheckin: true, ownerWarnedOnTelegram: true, graceLooksSoFar: 0, pastCheckinFractions: [] });
    const a = h.actions[0]!;
    expect(a.action).toBe("open-decision");
    expect(a.wording).toBe("model");
    expect(JSON.parse(a.detail!)).toMatchObject({ action: "grace", input: h.inputs[0] });
    expect(JSON.parse(a.detail!).evidence).toMatchObject({ baselineNonce: "5", observedNonce: "7", checkinAt: view().lastCheckin.toISOString() });
    // Between looks the grace stands without asking again.
    h.at(DEADLINE + 60_000 + 1_000);
    expect(await h.decider.decide(E, view(), DEADLINE)).toBe("grace");
    expect(h.inputs).toHaveLength(1);
    // The next look tells the model how long it has already waited.
    h.at(DEADLINE + 4 * 60_000);
    await h.decider.decide(E, view(), DEADLINE);
    expect(h.inputs[1]!.graceLooksSoFar).toBe(1);
    // The cap: open, and the model is not even asked.
    h.at(DEADLINE + MAX_GRACE);
    expect(await h.decider.decide(E, view(), DEADLINE)).toBe("open");
    expect(h.inputs).toHaveLength(2);
  });

  it("with no baseline the model is told so, and a failing model falls back to the rule (open)", async () => {
    const h = harness({ model: async () => { throw new Error("timeout"); } });
    h.at(DEADLINE + 60_000);
    expect(await h.decider.decide(E, view(), DEADLINE)).toBe("open");
    expect(h.actions[0]!.wording).toBe("rule");
    expect(JSON.parse(h.actions[0]!.detail!).input.ownerSignedOnChainSinceCheckin).toBeNull();
    expect(JSON.parse(h.actions[0]!.detail!).evidence).toMatchObject({ baselineNonce: null, observedNonce: null });
  });

  it("keeps its baseline across a restart", async () => {
    const store = new Store(":memory:");
    let nonce = 5n;
    const first = harness({ store, nonce: () => nonce });
    await first.decider.observe(E, view());
    nonce = 6n;
    const second = harness({ store, nonce: () => nonce });
    second.at(DEADLINE + 60_000);
    expect(await second.decider.decide(E, view(), DEADLINE)).toBe("grace");
  });

  it("sends the model numbers and booleans only", () => {
    const body = requestBody({ task: "open-claims", intervalMinutes: 40, minutesOverdue: 1, graceMinutesLeft: 9, ownerSignedOnChainSinceCheckin: true, ownerWarnedOnTelegram: false, graceLooksSoFar: 0, pastCheckinFractions: [] });
    const user = JSON.parse(JSON.parse(body).messages[1].content);
    expect(Object.values(user).every((v) => typeof v !== "string" || v === "open-claims")).toBe(true);
    expect(() => OpenClaimsInput.parse({ ...user, owner: "x" })).toThrow();
  });

  it("in the open-claims pass, grace holds back the agent's own openChallenge", async () => {
    let decision: "open" | "grace" = "grace";
    const opened: EstateRef[] = [];
    const deps = {
      estates: () => [E],
      isBalconEstate: async () => true,
      readEstate: async () => view(),
      limit: () => true,
      opened: () => undefined,
      open: async (e: EstateRef) => (opened.push(e), "tx"),
      record: () => {},
      watch: () => {},
      logAction: () => {},
      log: () => {},
      now: () => DEADLINE + OPEN_MARGIN_MS + 1,
      decider: { observe: async () => {}, decide: async () => decision },
    };
    await openOverdue(deps);
    expect(opened).toEqual([]);
    decision = "open";
    await openOverdue(deps);
    expect(opened).toEqual([E]);
  });
});

describe("the open-or-grace baseline, shared with the liveness watch", () => {
  it("is the owner's nonce first seen after this check-in, and none for another check-in", async () => {
    const h = harness({ nonce: () => 7n });
    expect(h.decider.baseline(E, CHECKIN)).toBeUndefined();
    await h.decider.observe(E, view());
    expect(h.decider.baseline(E, CHECKIN)).toMatchObject({ nonce: 7n });
    expect(h.decider.baseline(E, CHECKIN + 1)).toBeUndefined();
  });
});

describe("the open decision sees how late this owner usually checks in", () => {
  it("keeps how far into each earlier period the owner checked in, and the rule ignores it", async () => {
    const h = harness({ model: async () => ({ action: "grace", reason: "Often cuts it close." }) });
    const v = (checkin: number): EstateView => ({ ...view(), lastCheckin: new Date(checkin) });
    // Three periods, each check-in at 90% of the interval, then a missed deadline.
    let c = CHECKIN;
    for (let i = 0; i < 3; i++) {
      h.at(c + 60_000);
      await h.decider.observe(E, v(c));
      c += 0.9 * INTERVAL;
    }
    h.at(c + 60_000);
    await h.decider.observe(E, v(c));
    h.at(c + INTERVAL + 2 * 60_000);
    expect(await h.decider.decide(E, v(c), c + INTERVAL)).toBe("grace");
    expect(h.inputs[0]!.pastCheckinFractions).toEqual([0.9, 0.9, 0.9]);
    expect(h.inputs[0]!.ownerSignedOnChainSinceCheckin).toBe(false);
    expect(ruleOpenDecision(h.inputs[0]!).action).toBe("open");
  });
});
