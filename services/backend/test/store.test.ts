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
