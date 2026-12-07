import { describe, expect, it } from "vitest";
import { MemorySpendLedger, SpendCap } from "../src/spendCap.js";
import { Store } from "../src/store.js";
import { topUpHash, topUpSponsor, type TopUpDeps } from "../src/topUp.js";

const NOW = Date.UTC(2026, 11, 7, 12);
const DAY = "2026-12-07";
const CCD = 1_000_000n;

function setup(o: { sponsor?: bigint; executor?: bigint; earned?: bigint; cap?: bigint; sendFails?: "before" | "after" } = {}) {
  const store = new Store(":memory:");
  if (o.earned) store.claimYear("ee".repeat(32), "owner", o.earned, () => o.earned!, NOW);
  let sponsor = o.sponsor ?? 1n * CCD;
  let now = NOW;
  const sent: bigint[] = [];
  const logs: string[] = [];
  const cap = o.cap ?? 100n * CCD;
  const spend = new SpendCap(new MemorySpendLedger(), cap, (l) => logs.push(l), () => now);
  const deps: TopUpDeps = {
    settings: { belowMicroCcd: 5n * CCD, amountMicroCcd: 20n * CCD, dailyCapMicroCcd: cap },
    sponsorBalance: async () => sponsor,
    executorBalance: async () => o.executor ?? 1000n * CCD,
    feesEarned: () => store.feesEarned(),
    toppedUp: (day) => store.toppedUp(day),
    send: async (amount, reserve, submitted) => {
      if (o.sendFails === "before") throw new Error("node unreachable");
      reserve(2_000n);
      const tx = String(sent.length).padStart(2, "0").repeat(32);
      submitted(tx);
      if (o.sendFails === "after") throw new Error("finalization timed out");
      sent.push(amount);
      sponsor += amount;
      return tx;
    },
    reserve: (fee, what) => spend.reserve(fee, what),
    record: (t) => store.recordTopUp(t),
    logAction: (e) => store.logAction(e),
    log: (l) => logs.push(l),
    now: () => now,
  };
  return { store, deps, sent, logs, setSponsor: (v: bigint) => (sponsor = v), setNow: (t: number) => (now = t) };
}

describe("sponsor top-ups from fee earnings", () => {
  it("tops up when the sponsor is below the threshold, and logs it to the action log", async () => {
    const t = setup({ earned: 50n * CCD });
    const r = await topUpSponsor(t.deps);
    expect(r).toEqual({ done: true, txHash: "00".repeat(32), amountMicroCcd: 20n * CCD });
    expect(t.store.toppedUp()).toBe(20n * CCD);
    const log = t.store.agentLog();
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ action: "sponsor-top-up", outputHash: topUpHash({ txHash: "00".repeat(32), day: DAY, amountMicroCcd: 20n * CCD, at: NOW }) });
  });

  it("does nothing while the sponsor is at or above the threshold", async () => {
    const t = setup({ earned: 50n * CCD, sponsor: 5n * CCD });
    expect(await topUpSponsor(t.deps)).toEqual({ done: false, reason: "not-needed" });
    expect(t.sent).toHaveLength(0);
  });

  it("never sends more than the fees earned and not yet sent", async () => {
    const t = setup({ earned: 30n * CCD });
    expect(await topUpSponsor(t.deps)).toMatchObject({ done: true, amountMicroCcd: 20n * CCD });
    t.setSponsor(0n);
    expect(await topUpSponsor(t.deps)).toMatchObject({ done: true, amountMicroCcd: 10n * CCD });
    t.setSponsor(0n);
    expect(await topUpSponsor(t.deps)).toEqual({ done: false, reason: "no-earnings" });
    expect(t.sent).toEqual([20n * CCD, 10n * CCD]);
  });

  it("with no fees earned, sends nothing", async () => {
    const t = setup();
    expect(await topUpSponsor(t.deps)).toEqual({ done: false, reason: "no-earnings" });
    expect(t.sent).toHaveLength(0);
  });

  it("keeps a day's top-ups within the daily cap, and starts again the next day", async () => {
    const t = setup({ earned: 500n * CCD, cap: 30n * CCD });
    expect(await topUpSponsor(t.deps)).toMatchObject({ done: true, amountMicroCcd: 20n * CCD });
    t.setSponsor(0n);
    expect(await topUpSponsor(t.deps)).toMatchObject({ done: true, amountMicroCcd: 10n * CCD });
    t.setSponsor(0n);
    expect(await topUpSponsor(t.deps)).toEqual({ done: false, reason: "daily-cap" });
    t.setNow(NOW + 86_400_000);
    expect(await topUpSponsor(t.deps)).toMatchObject({ done: true, amountMicroCcd: 20n * CCD });
  });

  it("sends nothing if the executor holds less than the top-up", async () => {
    const t = setup({ earned: 50n * CCD, executor: 3n * CCD });
    expect(await topUpSponsor(t.deps)).toEqual({ done: false, reason: "executor-short" });
    expect(t.sent).toHaveLength(0);
  });

  it("counts a transfer the node accepted even if its finalization is not confirmed", async () => {
    const t = setup({ earned: 20n * CCD, sendFails: "after" });
    expect(await topUpSponsor(t.deps)).toEqual({ done: false, reason: "refused" });
    expect(t.store.toppedUp()).toBe(20n * CCD);
    expect(await topUpSponsor(t.deps)).toEqual({ done: false, reason: "no-earnings" });
  });

  it("records nothing when the transfer was never sent", async () => {
    const t = setup({ earned: 20n * CCD, sendFails: "before" });
    expect(await topUpSponsor(t.deps)).toEqual({ done: false, reason: "refused" });
    expect(t.store.toppedUp()).toBe(0n);
    expect(t.store.agentLog()).toHaveLength(0);
  });
});
