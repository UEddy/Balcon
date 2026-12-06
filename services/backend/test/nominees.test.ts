import { describe, expect, it } from "vitest";
import { AccountAddress } from "@concordium/web-sdk";
import { createNominee, type NomineeDeps } from "../src/nominees.js";
import { nomineeCommitment } from "../src/commitment.js";
import { Store } from "../src/store.js";

const OWNER = AccountAddress.fromBuffer(new Uint8Array(32).fill(2).buffer);
const OTHER = AccountAddress.toBase58(AccountAddress.fromBuffer(new Uint8Array(32).fill(9).buffer));
const ESTATE = { index: 7001n, subindex: 0n };
const SALT = new Uint8Array(32).fill(7);

function deps(over: Partial<NomineeDeps> = {}) {
  const store = new Store(":memory:");
  const d: NomineeDeps = {
    estateOwner: async (e) => (e.index === 7001n ? OWNER : undefined),
    yearActive: () => true,
    putSecret: store.putSecret.bind(store),
    limit: () => true,
    randomSalt: () => SALT,
    ...over,
  };
  return { d, store };
}

describe("owner salt creation", () => {
  it("returns the commitment and normalised value and keeps only salt and attribute under the commitment", async () => {
    const { d, store } = deps();
    const r = await createNominee(d, AccountAddress.toBase58(OWNER), ESTATE, { attribute: "idDocNo", value: " ab-12 345 " });
    const expected = nomineeCommitment(SALT, "idDocNo", "AB12345");
    expect(r).toEqual({ ok: true, commitmentHex: Buffer.from(expected).toString("hex"), normalised: "AB12345" });
    expect(store.get(ESTATE, expected)).toEqual({ salt: SALT, attribute: "idDocNo" });
  });

  it("draws a fresh random salt each time by default", async () => {
    const { d } = deps({ randomSalt: undefined as never });
    delete (d as { randomSalt?: unknown }).randomSalt;
    const a = await createNominee(d, AccountAddress.toBase58(OWNER), ESTATE, { attribute: "idDocNo", value: "AB1" });
    const b = await createNominee(d, AccountAddress.toBase58(OWNER), ESTATE, { attribute: "idDocNo", value: "AB1" });
    expect(a.ok && b.ok && a.commitmentHex !== b.commitmentHex).toBe(true);
  });

  it("refuses without a session, for someone else's estate, while the year has lapsed, and for an empty value", async () => {
    const { d } = deps();
    const owner = AccountAddress.toBase58(OWNER);
    expect(await createNominee(d, undefined, ESTATE, { attribute: "idDocNo", value: "A" })).toEqual({ ok: false, reason: "not-logged-in" });
    expect(await createNominee(d, OTHER, ESTATE, { attribute: "idDocNo", value: "A" })).toEqual({ ok: false, reason: "not-owner" });
    expect(await createNominee(d, owner, { index: 1n, subindex: 0n }, { attribute: "idDocNo", value: "A" })).toEqual({ ok: false, reason: "not-a-balcon-estate" });
    expect(await createNominee(deps({ yearActive: () => false }).d, owner, ESTATE, { attribute: "idDocNo", value: "A" })).toEqual({ ok: false, reason: "year-lapsed" });
    expect(await createNominee(d, owner, ESTATE, { attribute: "idDocNo", value: " ‐ " })).toEqual({ ok: false, reason: "empty-value" });
    expect(await createNominee(deps({ limit: () => false }).d, owner, ESTATE, { attribute: "idDocNo", value: "A" })).toEqual({ ok: false, reason: "rate-limited" });
  });
});
