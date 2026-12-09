import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { AccountAddress } from "@concordium/web-sdk";
import type { EstateView } from "../src/contract.js";
import { GROQ_MODEL, GroqModel, LivenessInput, requestBody, type Fetch } from "../src/groq.js";
import type { ActionEntry } from "../src/heirChat.js";
import { FIRST_LOOK, LivenessWatch, RULE_TAKES_OVER, ruleDecision } from "../src/livenessAgent.js";

const OWNER = AccountAddress.fromBuffer(new Uint8Array(32).fill(1).buffer);
const E = { index: 9300n, subindex: 0n };
const DAY = 86_400_000;
const T0 = Date.UTC(2026, 11, 1, 12, 0, 0);
const INTERVAL = 30 * DAY;

function view(over: Partial<EstateView> = {}): EstateView {
  return {
    owner: OWNER,
    executor: AccountAddress.fromBuffer(new Uint8Array(32).fill(2).buffer),
    checkinIntervalMs: BigInt(INTERVAL),
    challengePeriodMs: BigInt(7 * DAY),
    lastCheckin: new Date(T0),
    status: { kind: "Active" },
    items: [],
    heartbeatKey: undefined,
    heartbeatNonce: 0n,
    heartbeatStreak: 0,
    maxHeartbeatStreak: 2,
    ...over,
  };
}

function setup(model?: (i: LivenessInput) => Promise<{ action: "remind" | "wait"; reason: string }>) {
  let now = T0;
  let nonce = 10n;
  const actions: ActionEntry[] = [];
  const lines: string[] = [];
  const inputs: LivenessInput[] = [];
  const watch = new LivenessWatch({
    ownerNonce: async () => nonce,
    ...(model ? { model: { name: GROQ_MODEL, liveness: async (i: LivenessInput) => (inputs.push(i), model(i)) } } : {}),
    logAction: (e) => actions.push(e),
    log: (l) => lines.push(l),
    now: () => now,
  });
  return { watch, actions, lines, inputs, at: (f: number) => (now = T0 + f * INTERVAL), sign: () => (nonce += 1n) };
}

describe("liveness watch", () => {
  it("looks only inside its window, never once claims could open", async () => {
    const t = setup();
    t.at(0.1);
    expect(await t.watch.look(E, view())).toBeUndefined();
    t.at(RULE_TAKES_OVER + 0.01);
    expect(await t.watch.look(E, view())).toBeUndefined();
    t.at(0.5);
    expect(await t.watch.look(E, view({ status: { kind: "Challenge", since: new Date(T0) } }))).toBeUndefined();
    expect(t.actions).toHaveLength(0);
    t.at(FIRST_LOOK + 0.01);
    expect((await t.watch.look(E, view()))?.action).toBe("wait");
  });

  it("follows the model, reminds once per period, and logs every decision with a hash only", async () => {
    const t = setup(async (i) => (i.elapsedFraction > 0.4 ? { action: "remind", reason: "Cut close before." } : { action: "wait", reason: "Early." }));
    t.at(0.3);
    expect(await t.watch.look(E, view())).toMatchObject({ action: "wait", wording: "model" });
    t.at(0.45);
    expect(await t.watch.look(E, view())).toMatchObject({ action: "remind", wording: "model", reason: "Cut close before." });
    t.at(0.6);
    expect(await t.watch.look(E, view())).toBeUndefined();
    expect(t.actions.map((a) => [a.action, a.wording, a.model])).toEqual([
      ["liveness-decision", "model", GROQ_MODEL],
      ["liveness-decision", "model", GROQ_MODEL],
    ]);
    expect(t.actions[0]!.outputHash).toMatch(/^[0-9a-f]{64}$/);
    // What the model saw is the closed shape: numbers and booleans, no account.
    for (const i of t.inputs) {
      expect(LivenessInput.parse(i)).toEqual(i);
      expect(JSON.stringify(i)).not.toContain(AccountAddress.toBase58(OWNER));
    }
  });

  it("looks again at most every tenth of the period", async () => {
    const t = setup();
    t.at(0.3);
    expect(await t.watch.look(E, view())).toBeDefined();
    t.at(0.35);
    expect(await t.watch.look(E, view())).toBeUndefined();
    t.at(0.41);
    expect(await t.watch.look(E, view())).toBeDefined();
  });

  it("falls back to the rule when the model fails, and says so", async () => {
    const t = setup(async () => {
      throw new Error("groq answered 503");
    });
    t.at(0.55);
    expect(await t.watch.look(E, view())).toMatchObject({ action: "remind", wording: "rule" });
    expect(t.actions[0]).toMatchObject({ wording: "rule", model: null });
    expect(t.lines.some((l) => l.includes("the model failed, the rule decides"))).toBe(true);
  });

  it("sees the owner signing on-chain after a check-in, and the rule then waits", async () => {
    const t = setup();
    t.at(0.3);
    await t.watch.look(E, view());
    t.sign();
    t.at(0.55);
    const d = await t.watch.look(E, view());
    expect(d?.input.ownerSignedOnChainSinceCheckin).toBe(true);
    expect(d?.input.minutesSinceOwnerOnChain).toBe(0);
    expect(d?.action).toBe("wait");
  });

  it("starts over on a new check-in and remembers how late the last one was", async () => {
    const inputs: LivenessInput[] = [];
    const t = setup(async (i) => (inputs.push(i), { action: "remind", reason: "Now." }));
    t.at(0.5);
    await t.watch.look(E, view());
    // The owner checks in at 90% of the period; a new period starts.
    const next = view({ lastCheckin: new Date(T0 + 0.9 * INTERVAL) });
    t.at(0.9 + 0.3);
    expect((await t.watch.look(E, next))?.action).toBe("remind");
    expect(inputs.at(-1)!.pastCheckinFractions).toEqual([0.9]);
    expect(inputs.at(-1)!.elapsedFraction).toBeCloseTo(0.3, 3);
  });

  it("keeps its memory across a restart, and publishes each decision's record with its hash", async () => {
    const saved = new Map<string, string>();
    let nonce = 10n;
    const actions: ActionEntry[] = [];
    let now = T0 + 0.3 * INTERVAL;
    const make = () =>
      new LivenessWatch({
        ownerNonce: async () => nonce,
        logAction: (e) => actions.push(e),
        log: () => {},
        now: () => now,
        loadMemory: (e) => saved.get(`${e.index},${e.subindex}`),
        saveMemory: (e, m) => void saved.set(`${e.index},${e.subindex}`, m),
      });
    await make().look(E, view());
    nonce = 11n; // the owner signs something while the service restarts
    now = T0 + 0.55 * INTERVAL;
    const d = await make().look(E, view());
    // The baseline from before the restart is kept, so the activity is seen.
    expect(d?.input.ownerSignedOnChainSinceCheckin).toBe(true);
    expect(d?.action).toBe("wait");
    const detail = actions.at(-1)!.detail!;
    expect(createHash("sha256").update(detail).digest("hex")).toBe(actions.at(-1)!.outputHash);
    expect(JSON.parse(detail)).toMatchObject({ contract: "9300,0", action: "wait", wording: "rule", input: { ownerSignedOnChainSinceCheckin: true } });
    // What the input was read from, so it can be checked against the owner's transactions on-chain.
    expect(JSON.parse(detail).evidence).toEqual({ owner: AccountAddress.toBase58(OWNER), checkinAt: new Date(T0).toISOString(), baselineNonce: "10", baselineAt: new Date(T0 + 0.3 * INTERVAL).toISOString(), observedNonce: "11" });
  });

  it("has a plain rule", () => {
    const base = { task: "liveness", intervalMinutes: 43200, minutesLeft: 100, minutesSinceOwnerOnChain: null, pastCheckinFractions: [] as number[] } as const;
    expect(ruleDecision({ ...base, elapsedFraction: 0.4, ownerSignedOnChainSinceCheckin: false }).action).toBe("wait");
    expect(ruleDecision({ ...base, elapsedFraction: 0.6, ownerSignedOnChainSinceCheckin: true }).action).toBe("wait");
    expect(ruleDecision({ ...base, elapsedFraction: 0.6, ownerSignedOnChainSinceCheckin: false }).action).toBe("remind");
  });
});

describe("liveness model call", () => {
  const input: LivenessInput = { task: "liveness", intervalMinutes: 43200, elapsedFraction: 0.5, minutesLeft: 21600, ownerSignedOnChainSinceCheckin: false, minutesSinceOwnerOnChain: null, pastCheckinFractions: [0.95] };

  it("cannot be built from anything but the closed input shape", () => {
    expect(() => requestBody({ ...input, owner: AccountAddress.toBase58(OWNER) } as never)).toThrow();
    expect(() => requestBody({ ...input, elapsedFraction: 3 } as never)).toThrow();
    const sent = JSON.parse(requestBody(input)) as { messages: { content: string }[]; response_format: { json_schema: { strict: boolean } } };
    expect(JSON.parse(sent.messages[1]!.content)).toEqual(input);
    expect(sent.response_format.json_schema.strict).toBe(true);
  });

  it("refuses an answer outside remind or wait", async () => {
    const reply = (content: unknown): Fetch => async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify(content) } }] }) });
    await expect(new GroqModel("k", reply({ action: "remind", reason: "Late before." })).liveness(input)).resolves.toEqual({ action: "remind", reason: "Late before." });
    await expect(new GroqModel("k", reply({ action: "check-in", reason: "x" })).liveness(input)).rejects.toThrow();
  });
});

describe("liveness watch: shared baseline", () => {
  it("measures 'signed since checking in' from the open-or-grace baseline when there is one", async () => {
    const actions: ActionEntry[] = [];
    let now = T0 + 0.3 * INTERVAL;
    const watch = new LivenessWatch({
      // The owner signed once after checking in (nonce 10 -> 11) but before the watch first looked.
      ownerNonce: async () => 11n,
      logAction: (e) => actions.push(e),
      log: () => {},
      now: () => now,
      sharedBaseline: (_e, checkinAt) => (checkinAt === T0 ? { nonce: 10n, at: T0 + 1_000 } : undefined),
    });
    const d = await watch.look(E, view());
    expect(d?.input.ownerSignedOnChainSinceCheckin).toBe(true);
    now += 0.2 * INTERVAL;
    expect(actions).toHaveLength(1);
  });
});
