import { afterEach, describe, expect, it, vi } from "vitest";
import { AccountAddress } from "@concordium/web-sdk";
import { nomineeCommitment } from "../src/commitment.js";
import type { ClaimChain, EstateRef, PresentationCheck } from "../src/claims.js";
import type { EstateItem, EstateView } from "../src/contract.js";
import { LookupRefused, LookupService, unwrapPresentation, type LookupDeps } from "../src/lookup.js";
import { Store } from "../src/store.js";

const addr = (n: number) => AccountAddress.fromBuffer(new Uint8Array(32).fill(n).buffer);
const OWNER = addr(1);
const EXECUTOR = addr(2);
const HEIR = addr(3);
const ESTATE: EstateRef = { index: 9000n, subindex: 0n };
const OTHER: EstateRef = { index: 9001n, subindex: 0n };
const SALT = new Uint8Array(32).fill(0x5a);
const OTHER_SALT = new Uint8Array(32).fill(0x33);
/** The proven value. The tests check it never leaves the comparison. */
const DOC = "ZQ7781234";
const NOW = Date.UTC(2026, 11, 7, 12, 0, 0);
const CRED = "aa".repeat(48);

function item(over: Partial<EstateItem> = {}): EstateItem {
  return {
    id: 0,
    kind: "Ccd",
    amountMicroCcd: 5_000_000n,
    nomineeCommitment: nomineeCommitment(SALT, "idDocNo", DOC),
    sealedHash: new Uint8Array(32),
    attestation: undefined,
    released: false,
    ...over,
  };
}

function view(status: EstateView["status"], items: EstateItem[] = [item()]): EstateView {
  return {
    owner: OWNER,
    executor: EXECUTOR,
    checkinIntervalMs: 180_000n,
    challengePeriodMs: 120_000n,
    lastCheckin: new Date(NOW - 600_000),
    status,
    items,
    heartbeatKey: undefined,
    heartbeatNonce: 0n,
    heartbeatStreak: 0,
    maxHeartbeatStreak: 2,
  };
}

const CHALLENGE = { kind: "Challenge", since: new Date(NOW - 60_000) } as EstateView["status"];
const ACTIVE = { kind: "Active" } as EstateView["status"];

function chain(opts: { estate?: EstateView; revealed?: string; readDelayMs?: number; check?: PresentationCheck } = {}) {
  const c: LookupDeps["chain"] & { contexts: string[] } = {
    contexts: [],
    async anchorRequest(a: Parameters<ClaimChain["anchorRequest"]>[0]) {
      c.contexts.push(a.contextString);
      return { request: { req: true }, anchorTx: "ab".repeat(32) };
    },
    async checkPresentation() {
      return (
        opts.check ?? {
          ok: true,
          credentials: [{ kind: "account", credId: CRED, revealed: { idDocNo: opts.revealed ?? DOC } }],
          auditRecord: {},
        }
      );
    },
    async credentialInfo() {
      return { account: HEIR, validFrom: "202501", validTo: "203012" };
    },
    async readEstate() {
      if (opts.readDelayMs) await new Promise((r) => setTimeout(r, opts.readDelayMs));
      return opts.estate ?? view(CHALLENGE);
    },
  };
  return c;
}

function storeWith(...rows: [EstateRef, Uint8Array][]) {
  const store = new Store(":memory:");
  for (const [estate, salt] of rows) store.putSecret(estate, nomineeCommitment(salt, "idDocNo", salt === SALT ? DOC : "OTHER0001"), { salt, attribute: "idDocNo" });
  return store;
}

function service(c: LookupDeps["chain"], secrets: LookupDeps["secrets"], over: Partial<LookupDeps> = {}) {
  return new LookupService({ chain: c, secrets, resourceId: "https://example.test", limit: () => true, dailyLimit: 100, now: () => NOW, sleep: async () => {}, ...over });
}

async function run(s: LookupService) {
  const { lookupId } = await s.start("conn", "idDocNo");
  return s.complete(lookupId, { presentation: true });
}

afterEach(() => vi.restoreAllMocks());

describe("heir lookup", () => {
  it("finds the item when claims are open", async () => {
    const s = service(chain(), storeWith([ESTATE, SALT], [OTHER, OTHER_SALT]));
    expect(await run(s)).toEqual({ found: true, matches: [{ estate: { index: "9000", subindex: "0" }, itemId: 0, state: "open" }] });
  });

  it("gives the neutral answer for a match while the owner still checks in", async () => {
    const s = service(chain({ estate: view(ACTIVE) }), storeWith([ESTATE, SALT]));
    expect(await run(s)).toEqual({ found: false });
  });

  it("gives the same neutral answer when nothing matches", async () => {
    const s = service(chain({ revealed: "NOBODY999" }), storeWith([ESTATE, SALT], [OTHER, OTHER_SALT]));
    expect(await run(s)).toEqual({ found: false });
  });

  it("shows an item handed over to this heir, and hides one handed to another account", async () => {
    const mine = item({ id: 0, released: true, attestation: { heir: HEIR, proofAnchor: new Uint8Array(32), at: new Date(NOW - 1e6) } });
    const theirs = item({ id: 1, released: true, attestation: { heir: addr(9), proofAnchor: new Uint8Array(32), at: new Date(NOW - 1e6) } });
    const s = service(chain({ estate: view({ kind: "Settled" } as EstateView["status"], [mine, theirs]) }), storeWith([ESTATE, SALT]));
    expect(await run(s)).toEqual({ found: true, matches: [{ estate: { index: "9000", subindex: "0" }, itemId: 0, state: "released" }] });
  });

  it("anchors a request whose context names no estate, and a lookup id works once", async () => {
    const c = chain();
    const s = service(c, storeWith([ESTATE, SALT]));
    const { lookupId } = await s.start("conn", "idDocNo");
    expect(c.contexts).toEqual(["Balcon heir lookup"]);
    await s.complete(lookupId, {});
    await expect(s.complete(lookupId, {})).rejects.toThrow(LookupRefused);
  });

  it("refuses a failed proof, and enforces the rate and daily limits", async () => {
    const bad = service(chain({ check: { ok: false, error: "nope" } }), storeWith());
    await expect(run(bad)).rejects.toMatchObject({ reason: "proof-invalid" });
    const idApp = service(chain({ check: { ok: false, error: 'Request statement does not include "identity" source' } }), storeWith());
    await expect(run(idApp)).rejects.toMatchObject({ reason: "identity-credential" });
    const expired = service(chain({ check: { ok: false, error: "One or more credentials included in the presentation is not active." } }), storeWith());
    await expect(run(expired)).rejects.toMatchObject({ reason: "credential-expired" });
    await expect(service(chain(), storeWith(), { limit: () => false }).start("c", "idDocNo")).rejects.toMatchObject({ reason: "rate-limited" });
    const capped = service(chain(), storeWith(), { dailyLimit: 1 });
    await capped.start("c", "idDocNo");
    await expect(capped.start("c", "idDocNo")).rejects.toMatchObject({ reason: "daily-limit" });
  });

  it("takes the same time for both neutral answers", async () => {
    // Real clock and sleep. The Active match also reads the chain (slowed to 40 ms); the floor hides it.
    const floorMs = 150;
    const time = async (s: LookupService) => {
      const { lookupId } = await s.start("conn", "idDocNo");
      const t0 = performance.now();
      const r = await s.complete(lookupId, {});
      expect(r).toEqual({ found: false });
      return performance.now() - t0;
    };
    const real = { now: Date.now, sleep: (ms: number) => new Promise<void>((r) => setTimeout(r, ms)), floorMs };
    const active: number[] = [];
    const none: number[] = [];
    for (let i = 0; i < 5; i++) {
      active.push(await time(service(chain({ estate: view(ACTIVE), readDelayMs: 40 }), storeWith([ESTATE, SALT]), real)));
      none.push(await time(service(chain({ revealed: "NOBODY999", readDelayMs: 40 }), storeWith([ESTATE, SALT]), real)));
    }
    const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[2]!;
    expect(median(active)).toBeGreaterThanOrEqual(floorMs - 5);
    expect(Math.abs(median(active) - median(none))).toBeLessThan(20);
  });

  it("never lets the proven value reach logs or storage", async () => {
    const printed: string[] = [];
    for (const m of ["log", "info", "warn", "error", "debug"] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void printed.push(a.map(String).join(" ")));
    const logged: string[] = [];
    const store = storeWith([ESTATE, SALT]);
    const failing = chain();
    failing.readEstate = async () => {
      throw new Error("node down");
    };
    for (const c of [chain(), chain({ estate: view(ACTIVE) }), chain({ revealed: "NOBODY999" }), failing]) {
      const s = service(c, store, { log: (l) => logged.push(l) });
      const r = await run(s);
      expect(JSON.stringify(r)).not.toContain(DOC);
      // The service keeps nothing about the heir between calls.
      expect(JSON.stringify([...(s as unknown as { pending: Map<string, unknown> }).pending.values()])).not.toContain(DOC);
    }
    expect(logged).toEqual(["heir lookup: a chain read failed; answered with the neutral line"]);
    expect([...printed, ...logged].join("\n")).not.toContain(DOC);
    // Nothing in the database holds the value: dump every table as text.
    const db = (store as unknown as { db: { prepare(sql: string): { all(): Record<string, unknown>[] } } }).db;
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => String(r.name));
    const dump = tables.map((t) => JSON.stringify(db.prepare(`SELECT * FROM ${t}`).all(), (_k, v) => (v instanceof Uint8Array ? Buffer.from(v).toString("latin1") : v))).join("\n");
    expect(dump).not.toContain(DOC);
  });
});

describe("unwrapPresentation", () => {
  it("unwraps a wallet's verifiablePresentationJson, as a string or an object", () => {
    expect(unwrapPresentation({ a: 1 })).toEqual({ a: 1 });
    expect(unwrapPresentation("{\"a\":2}")).toEqual({ a: 2 });
    expect(unwrapPresentation({ verifiablePresentationJson: "{\"a\":3}" })).toEqual({ a: 3 });
    expect(unwrapPresentation({ verifiablePresentationJson: { a: 4 } })).toEqual({ a: 4 });
  });
});
