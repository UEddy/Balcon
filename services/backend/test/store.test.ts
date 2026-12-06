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

  it("lets a fee payment be claimed once, whatever the hash case", () => {
    const s = new Store(":memory:");
    expect(s.claim("AB".repeat(32), "e1")).toBe(true);
    expect(s.claim("ab".repeat(32), "e2")).toBe(false);
    expect(s.claim("cd".repeat(32), "e1")).toBe(false);
    expect(s.paidTx("e1")).toBe("ab".repeat(32));
    expect(s.paidTx("e2")).toBeUndefined();
  });
});
