import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { AccountAddress } from "@concordium/web-sdk";
import { openOverdue, openedDetail, openedHash, servedBy, pingWhileOpen, takeOverHash, takeOverWhenQuiet, TAKEOVER_PERIODS, type AutoOpenDeps } from "../src/autoOpen.js";
import { OPEN_MARGIN_MS, type EstateRef } from "../src/claims.js";
import type { EstateView } from "../src/contract.js";
import { RateLimiter } from "../src/sponsor.js";
import { Store } from "../src/store.js";

const addr = (n: number) => AccountAddress.fromBuffer(new Uint8Array(32).fill(n).buffer);
const NOW = Date.UTC(2026, 11, 7, 12);
const ESTATE: EstateRef = { index: 9000n, subindex: 0n };
const OTHER: EstateRef = { index: 9001n, subindex: 0n };
const INTERVAL = 180_000;

function view(over: Partial<EstateView> = {}): EstateView {
  return {
    owner: addr(1),
    executor: addr(2),
    checkinIntervalMs: BigInt(INTERVAL),
    challengePeriodMs: 120_000n,
    lastCheckin: new Date(NOW - 600_000),
    status: { kind: "Active" },
    items: [],
    heartbeatKey: undefined,
    heartbeatNonce: 0n,
    heartbeatStreak: 0,
    maxHeartbeatStreak: 2,
    ...over,
  };
}

function setup(o: { views?: Map<string, EstateView>; balcon?: (e: EstateRef) => boolean; openFails?: boolean } = {}) {
  const store = new Store(":memory:");
  const views = o.views ?? new Map([[`${ESTATE.index}`, view()]]);
  let now = NOW;
  const opened: EstateRef[] = [];
  const logs: string[] = [];
  const limiter = new RateLimiter(1, 60, 60_000, () => now);
  const deps: AutoOpenDeps = {
    estates: () => [...views.keys()].map((k) => ({ index: BigInt(k), subindex: 0n })),
    isBalconEstate: async (e) => (o.balcon ? o.balcon(e) : true),
    readEstate: async (e) => views.get(`${e.index}`)!,
    limit: (e) => limiter.take(`${e.index},${e.subindex}`),
    opened: (e, d) => store.openedClaims(e, d),
    open: async (e) => {
      if (o.openFails) throw new Error("rejected");
      opened.push(e);
      // The contract now shows the claim period.
      views.set(`${e.index}`, view({ status: { kind: "Challenge", since: new Date(now) } }));
      return "cc".repeat(32);
    },
    record: (e, d, tx) => store.setOpenedClaims(e, d, tx),
    watch: (e) => store.watch(e),
    logAction: (e) => store.logAction(e),
    log: (l) => logs.push(l),
    now: () => now,
  };
  return { store, deps, opened, logs, views, setNow: (t: number) => (now = t) };
}

describe("the agent opens claims on its own", () => {
  it("opens once the deadline and the margin have passed, then watches and logs it", async () => {
    const lastCheckin = NOW - INTERVAL - OPEN_MARGIN_MS - 1;
    const t = setup({ views: new Map([[`${ESTATE.index}`, view({ lastCheckin: new Date(lastCheckin) })]]) });
    expect(await openOverdue(t.deps)).toEqual([{ estate: ESTATE, txHash: "cc".repeat(32) }]);
    expect(t.store.watched()).toEqual([ESTATE]);
    expect(t.store.openedClaims(ESTATE, lastCheckin + INTERVAL)).toBe("cc".repeat(32));
    expect(t.store.agentLog().map((r) => r.action)).toEqual(["open-claims"]);
    // The row publishes what its output hash covers, so a reader can tie it to the transaction.
    const [row] = t.store.agentLogEntries(1, 10);
    const detail = JSON.parse(row!.detail!) as { tx: string; deadline: number };
    expect(detail).toMatchObject({ tx: "cc".repeat(32), deadline: lastCheckin + INTERVAL });
    expect(createHash("sha256").update(row!.detail!).digest("hex")).toBe((JSON.parse(row!.record) as { output: string }).output);
  });

  it("leaves alone an estate whose owner moved the executor away from Balcon, unless Balcon is its backup", async () => {
    const BALCON = AccountAddress.toBase58(addr(2));
    const lastCheckin = new Date(NOW - INTERVAL - OPEN_MARGIN_MS - 1);
    const moved = setup({ views: new Map([[`${ESTATE.index}`, view({ executor: addr(7), lastCheckin })]]) });
    expect(await openOverdue({ ...moved.deps, executor: BALCON })).toEqual([]);
    expect(moved.store.agentLog()).toEqual([]);
    const backup = setup({ views: new Map([[`${ESTATE.index}`, view({ executor: addr(7), backupExecutor: addr(2), lastCheckin })]]) });
    expect(await openOverdue({ ...backup.deps, executor: BALCON })).toHaveLength(1);
    expect(servedBy(view(), BALCON)).toBe(true);
    expect(servedBy(view({ executor: addr(7), backupExecutor: null }), BALCON)).toBe(false);
  });

  it("publishes the record behind older open-claims rows that hash to it, and nothing else", () => {
    const store = new Store(":memory:");
    const deadline = NOW - 60_000;
    const tx = "dd".repeat(32);
    store.setOpenedClaims(ESTATE, deadline, tx);
    // Logged before rows carried their record: same hash, no detail.
    store.logAction({ estate: ESTATE, action: "open-claims", outputHash: openedHash(ESTATE, deadline, tx), wording: "rule", model: null, at: NOW });
    store.logAction({ estate: ESTATE, action: "open-claims", outputHash: "ee".repeat(32), wording: "rule", model: null, at: NOW });
    expect(store.backfillOpenedDetails(openedDetail)).toBe(1);
    const [a, b] = store.agentLogEntries(1, 10);
    expect(a!.detail).toBe(openedDetail(ESTATE, deadline, tx));
    expect(b!.detail).toBeNull();
    expect(store.backfillOpenedDetails(openedDetail)).toBe(0);
  });

  it("never opens before the deadline, nor within the margin after it", async () => {
    for (const late of [-60_000, 0, OPEN_MARGIN_MS]) {
      const t = setup({ views: new Map([[`${ESTATE.index}`, view({ lastCheckin: new Date(NOW - INTERVAL - late) })]]) });
      expect(await openOverdue(t.deps)).toEqual([]);
      expect(t.opened).toHaveLength(0);
    }
  });

  it("never opens the same missed deadline twice", async () => {
    const t = setup();
    expect(await openOverdue(t.deps)).toHaveLength(1);
    // The claim period shows: nothing to do.
    t.setNow(NOW + 120_000);
    expect(await openOverdue(t.deps)).toEqual([]);
    // Even if a read still showed the estate Active for the same deadline (a lagging node), it is not sent again.
    t.views.set(`${ESTATE.index}`, view());
    t.setNow(NOW + 240_000);
    expect(await openOverdue(t.deps)).toEqual([]);
    expect(t.opened).toHaveLength(1);
  });

  it("opens again for a new deadline after the owner checked in and missed again", async () => {
    const t = setup();
    expect(await openOverdue(t.deps)).toHaveLength(1);
    t.views.set(`${ESTATE.index}`, view({ lastCheckin: new Date(NOW + 60_000) }));
    t.setNow(NOW + 60_000 + INTERVAL + OPEN_MARGIN_MS + 1);
    expect(await openOverdue(t.deps)).toHaveLength(1);
    expect(t.opened).toHaveLength(2);
  });

  it("never opens claims on another module's contract", async () => {
    const t = setup({ views: new Map([[`${ESTATE.index}`, view()], [`${OTHER.index}`, view()]]), balcon: (e) => e.index === ESTATE.index });
    expect(await openOverdue(t.deps)).toEqual([{ estate: ESTATE, txHash: "cc".repeat(32) }]);
    expect(t.opened).toEqual([ESTATE]);
  });

  it("leaves claim periods and settled estates alone", async () => {
    const t = setup({
      views: new Map([
        [`${ESTATE.index}`, view({ status: { kind: "Challenge", since: new Date(NOW - 1000) } })],
        [`${OTHER.index}`, view({ status: { kind: "Settled" } })],
      ]),
    });
    expect(await openOverdue(t.deps)).toEqual([]);
  });

  it("keeps to the button's rate limit, shared per estate", async () => {
    const t = setup();
    t.deps.limit(ESTATE);
    expect(await openOverdue(t.deps)).toEqual([]);
    t.setNow(NOW + 61_000);
    expect(await openOverdue(t.deps)).toHaveLength(1);
  });

  it("records nothing when the transaction fails, so the next pass can try again", async () => {
    const t = setup({ openFails: true });
    expect(await openOverdue(t.deps)).toEqual([]);
    expect(t.store.agentLog()).toHaveLength(0);
    expect(t.logs.some((l) => l.includes("failed: rejected"))).toBe(true);
  });
});

describe("executor ping while claims are open", () => {
  const PERIOD = 120_000;
  const open = (since: number, seen: number | undefined, over: Partial<EstateView> = {}) =>
    view({ status: { kind: "Challenge", since: new Date(since) }, backupExecutor: addr(8), ...(seen === undefined ? {} : { executorSeen: new Date(seen) }), ...over });

  async function pass(views: EstateView[], now = NOW) {
    const pinged: bigint[] = [];
    const r = await pingWhileOpen({
      estates: () => views.map((_, i) => ({ index: BigInt(i), subindex: 0n })),
      isBalconEstate: async () => true,
      readEstate: async (e) => views[Number(e.index)]!,
      executor: AccountAddress.toBase58(addr(2)),
      ping: async (e) => (pinged.push(e.index), `tx${e.index}`),
      log: () => {},
      now: () => now,
    });
    return { pinged, r };
  }

  it("pings once a waiting period has passed since its last sign of life, only where it is the executor", async () => {
    const { pinged } = await pass([
      open(NOW - PERIOD, NOW - PERIOD), // a full period since the last sign: ping
      open(NOW - 10 * PERIOD, NOW - PERIOD + 1), // pinged recently: wait
      open(NOW - PERIOD - 1, undefined), // first module, no ping entrypoint: skip
      open(NOW - 5 * PERIOD, NOW - 5 * PERIOD, { executor: addr(7) }), // another executor (or the backup took over): skip
      view(), // Active: nothing to show
      open(NOW - 3 * PERIOD, 0), // never seen since the opening: counts from the opening
      open(NOW - 3 * PERIOD, 0, { backupExecutor: null }), // no backup named: a ping would protect nothing
    ]);
    expect(pinged).toEqual([0n, 5n]);
  });

  it("keeps going when one ping fails", async () => {
    const views = [open(NOW - 2 * PERIOD, 0), open(NOW - 2 * PERIOD, 0)];
    const pinged: bigint[] = [];
    const r = await pingWhileOpen({
      estates: () => views.map((_, i) => ({ index: BigInt(i), subindex: 0n })),
      isBalconEstate: async () => true,
      readEstate: async (e) => views[Number(e.index)]!,
      executor: AccountAddress.toBase58(addr(2)),
      ping: async (e) => {
        if (e.index === 0n) throw new Error("daily cap spent");
        pinged.push(e.index);
        return "tx";
      },
      log: () => {},
      now: () => NOW,
    });
    expect(r.map((x) => x.estate.index)).toEqual([1n]);
  });
});

describe("the backup's agent takes over only once Balcon has gone quiet", () => {
  const PERIOD = 120_000;
  const BACKUP = addr(5);
  const quiet = (since: number, seen: number | undefined, over: Partial<EstateView> = {}) =>
    view({ status: { kind: "Challenge", since: new Date(since) }, backupExecutor: BACKUP, ...(seen === undefined ? {} : { executorSeen: new Date(seen) }), ...over });
  const LIMIT = TAKEOVER_PERIODS * PERIOD + OPEN_MARGIN_MS;

  async function pass(views: EstateView[], takeOverFails = false) {
    const taken: bigint[] = [];
    const watched: bigint[] = [];
    const actions: { action: string; outputHash: string }[] = [];
    const r = await takeOverWhenQuiet({
      estates: () => views.map((_, i) => ({ index: BigInt(i), subindex: 0n })),
      isBalconEstate: async () => true,
      readEstate: async (e) => views[Number(e.index)]!,
      executor: AccountAddress.toBase58(BACKUP),
      takeOver: async (e) => {
        if (takeOverFails && e.index === 0n) throw new Error("TakeOverTooEarly");
        taken.push(e.index);
        return `tx${e.index}`;
      },
      watch: (e) => watched.push(e.index),
      logAction: (a) => actions.push({ action: a.action, outputHash: a.outputHash }),
      log: () => {},
      now: () => NOW,
    });
    return { taken, watched, actions, r };
  }

  it("takes over after four quiet waiting periods plus the clock margin, only where it is the named backup", async () => {
    const { taken, watched, actions } = await pass([
      quiet(NOW - LIMIT - 1, NOW - LIMIT - 1), // quiet long enough: take over
      quiet(NOW - 10 * PERIOD, NOW - LIMIT + 1), // Balcon pinged recently: wait
      quiet(NOW - LIMIT - 1, NOW - LIMIT - 1, { backupExecutor: addr(8) }), // someone else's backup: skip
      quiet(NOW - LIMIT - 1, NOW - LIMIT - 1, { backupExecutor: null }), // no backup named: skip
      quiet(NOW - LIMIT - 1, undefined), // first module, no takeOver: skip
      view({ backupExecutor: BACKUP, executorSeen: new Date(0) }), // Active: the owner is alive, nothing to take
      quiet(NOW - LIMIT, NOW - LIMIT), // exactly at the limit: wait for the margin
    ]);
    expect(taken).toEqual([0n]);
    expect(watched).toEqual([0n]);
    expect(actions).toEqual([{ action: "take-over", outputHash: takeOverHash({ index: 0n, subindex: 0n }, NOW - LIMIT - 1, "tx0") }]);
  });

  it("keeps going when one takeover fails", async () => {
    const { r } = await pass([quiet(0, 0), quiet(0, 0)], true);
    expect(r.map((x) => x.estate.index)).toEqual([1n]);
  });
});
