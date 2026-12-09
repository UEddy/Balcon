import { describe, expect, it } from "vitest";
import { Store } from "../src/store.js";

const E = { index: 7001n, subindex: 0n };

describe("store", () => {
  it("keeps nominee salts per estate item and refuses duplicates", () => {
    const s = new Store(":memory:");
    const salt = new Uint8Array(32).fill(9);
    const c0 = new Uint8Array(32).fill(1);
    s.putSecret(E, c0, { salt, attribute: "idDocNo" });
    expect(s.get(E, c0)).toEqual({ salt, attribute: "idDocNo" });
    expect(s.get(E, new Uint8Array(32).fill(2))).toBeUndefined();
    expect(s.get({ index: 7001n, subindex: 1n }, c0)).toBeUndefined();
    expect(() => s.putSecret(E, c0, { salt, attribute: "idDocNo" })).toThrow();
    expect(() => s.putSecret(E, new Uint8Array(32).fill(3), { salt: new Uint8Array(31), attribute: "idDocNo" })).toThrow();
    expect(() => s.putSecret(E, new Uint8Array(31), { salt, attribute: "idDocNo" })).toThrow();
  });

  it("tracks estates to watch for release", () => {
    const s = new Store(":memory:");
    s.watch(E);
    s.watch(E);
    s.watch({ index: 2n ** 63n, subindex: 1n });
    expect(s.watched()).toEqual([E, { index: 2n ** 63n, subindex: 1n }]);
    s.unwatch(E);
    expect(s.watched()).toEqual([{ index: 2n ** 63n, subindex: 1n }]);
  });

  it("counts a payment once, charges setup with the first year, and extends from the later of now or paid-until", () => {
    const s = new Store(":memory:");
    const due = (first: boolean) => (first ? 1500n : 500n);
    const now = Date.UTC(2026, 11, 6);
    expect(s.paidUntil("A")).toBeUndefined();
    // A first payment of only the yearly fee is refused, and nothing is recorded.
    expect(s.claimYear("00".repeat(32), "A", 500n, due, now)).toEqual({ refused: "wrong-amount" });
    expect(s.payment("00".repeat(32))).toBeUndefined();
    expect(s.claimYear("AB".repeat(32), "A", 1500n, due, now)).toEqual({ paidUntil: Date.UTC(2027, 11, 6), fresh: true });
    expect(s.payment("ab".repeat(32))).toEqual({ account: "A", amountMicroCcd: 1500n });
    // The same payment again: no change for its payer, refused for anyone else, whatever the hash case.
    expect(s.claimYear("ab".repeat(32), "A", 1500n, due, now + 1)).toEqual({ paidUntil: Date.UTC(2027, 11, 6), fresh: false });
    expect(s.claimYear("ab".repeat(32), "B", 1500n, due, now)).toEqual({ refused: "already-used" });
    // Renewals are the yearly fee only; setup is never charged twice.
    expect(s.claimYear("01".repeat(32), "A", 1500n, due, now)).toEqual({ refused: "wrong-amount" });
    // Renewing early adds a year to paid-until, not to now.
    expect(s.claimYear("cd".repeat(32), "A", 500n, due, Date.UTC(2027, 10, 20))).toEqual({ paidUntil: Date.UTC(2028, 11, 6), fresh: true });
    // Renewing after a lapse adds a year to now.
    expect(s.claimYear("ef".repeat(32), "A", 500n, due, Date.UTC(2029, 2, 1))).toEqual({ paidUntil: Date.UTC(2030, 2, 1), fresh: true });
    expect(s.paidUntil("A")).toBe(Date.UTC(2030, 2, 1));
    expect(s.paidUntil("B")).toBeUndefined();
  });
});

describe("agent log migration", () => {
  it("rebuilds an older log once, keeping its rows and hashes, and then takes top-ups and openings", async () => {
    const { DatabaseSync } = await import("node:sqlite");
    const { mkdtempSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const path = join(mkdtempSync(join(tmpdir(), "balcon-")), "old.db");
    const old = new DatabaseSync(path);
    old.exec(`CREATE TABLE agent_log (
        seq INTEGER PRIMARY KEY, at INTEGER NOT NULL, estate_index TEXT NOT NULL, estate_subindex TEXT NOT NULL,
        item_id INTEGER NOT NULL, action TEXT NOT NULL CHECK (action IN ('heir-chat', 'paperwork')), output_hash TEXT NOT NULL,
        wording TEXT NOT NULL, model TEXT, record_hash TEXT NOT NULL, chain_hash TEXT NOT NULL) STRICT;
      INSERT INTO agent_log VALUES (1, 5, '1', '0', 0, 'heir-chat', 'ab', 'template', NULL, 'r1', 'c1');`);
    old.close();
    const s = new Store(path);
    expect(s.agentLog()).toEqual([{ seq: 1, action: "heir-chat", outputHash: "ab", recordHash: "r1", chainHash: "c1" }]);
    s.logAction({ action: "sponsor-top-up", outputHash: "cd".repeat(32), wording: "rule", model: null, at: 6 });
    s.logAction({ estate: { index: 1n, subindex: 0n }, action: "open-claims", outputHash: "ef".repeat(32), wording: "rule", model: null, at: 7 });
    s.logAction({ estate: { index: 1n, subindex: 0n }, action: "liveness-decision", outputHash: "aa".repeat(32), wording: "model", model: "m", at: 8 });
    s.logAction({ estate: { index: 1n, subindex: 0n }, action: "take-over", outputHash: "bb".repeat(32), wording: "rule", model: null, at: 9 });
    expect(s.agentLog().map((r) => r.action)).toEqual(["heir-chat", "sponsor-top-up", "open-claims", "liveness-decision", "take-over"]);
    s.close();
    // Opening it again changes nothing.
    const again = new Store(path);
    expect(again.agentLog()).toHaveLength(5);
    again.close();
  });
});
