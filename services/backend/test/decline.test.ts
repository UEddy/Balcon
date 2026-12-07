import { describe, expect, it } from "vitest";
import { AccountAddress } from "@concordium/web-sdk";
import { ClaimRefused, ClaimService, type ClaimChain, type EstateRef, type PresentationCheck } from "../src/claims.js";
import { nomineeCommitment } from "../src/commitment.js";
import type { EstateItem, EstateView } from "../src/contract.js";
import { anchorFallbacks, declineRecord, fallbackRecord, setFallback, sha256hex, storeDeclines, type FallbackChoice, type FallbackDeps } from "../src/fallback.js";
import { Store } from "../src/store.js";
import type { ActionEntry } from "../src/heirChat.js";

const addr = (n: number) => AccountAddress.fromBuffer(new Uint8Array(32).fill(n).buffer);
const OWNER = addr(1);
const EXECUTOR = addr(2);
const HEIR = addr(3);
const BACKUP = addr(5);
const OTHER = addr(6);
const CHARITY = addr(7);
const ESTATE: EstateRef = { index: 9100n, subindex: 0n };
const NOW = Date.UTC(2026, 11, 7, 12, 0, 0);
const PERIOD = 120_000n;

const salt = (n: number) => new Uint8Array(32).fill(n);
const HEIR_DOC = "AB123456";
const BACKUP_DOC = "CD654321";
const OTHER_DOC = "EF111111";
const HEIR_C = nomineeCommitment(salt(0x5a), "idDocNo", HEIR_DOC);
const BACKUP_C = nomineeCommitment(salt(0x5b), "idDocNo", BACKUP_DOC);
const OTHER_C = nomineeCommitment(salt(0x5c), "idDocNo", OTHER_DOC);
const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");

const CREDS: Record<string, { doc: string; account: AccountAddress.Type }> = {
  ["aa".repeat(48)]: { doc: HEIR_DOC, account: HEIR },
  ["bb".repeat(48)]: { doc: BACKUP_DOC, account: BACKUP },
  ["cc".repeat(48)]: { doc: OTHER_DOC, account: OTHER },
};
const HEIR_P = "aa".repeat(48);
const BACKUP_P = "bb".repeat(48);
const OTHER_P = "cc".repeat(48);

function item(over: Partial<EstateItem>): EstateItem {
  return { id: 0, kind: "Ccd", amountMicroCcd: 5_000_000n, nomineeCommitment: HEIR_C, sealedHash: new Uint8Array(32), attestation: undefined, released: false, ...over };
}

/** A chain whose estate state follows the writes: attest records an attestation, release releases. */
function world(items: EstateItem[] = [item({ id: 0 }), item({ id: 1, nomineeCommitment: OTHER_C })]) {
  let now = NOW;
  const state: EstateView = {
    owner: OWNER,
    executor: EXECUTOR,
    checkinIntervalMs: 180_000n,
    challengePeriodMs: PERIOD,
    lastCheckin: new Date(NOW - 600_000),
    status: { kind: "Challenge", since: new Date(NOW - 60_000) },
    items,
    heartbeatKey: undefined,
    heartbeatNonce: 0n,
    heartbeatStreak: 0,
    maxHeartbeatStreak: 2,
  };
  const calls = { attest: [] as { itemId: number; heir: string; anchor: string }[], release: [] as number[], anchors: [] as string[] };
  const chain: ClaimChain = {
    async anchorRequest() {
      return { request: {}, anchorTx: "11".repeat(32) };
    },
    async checkPresentation(_id, _req, presentation): Promise<PresentationCheck> {
      const p = presentation as { cred: string; doc?: string; bad?: boolean };
      if (p.bad) return { ok: false, error: "bad proof" };
      const doc = p.doc ?? CREDS[p.cred]!.doc;
      return { ok: true, credentials: [{ kind: "account", credId: p.cred, revealed: { idDocNo: doc } }], auditRecord: { p } };
    },
    async credentialInfo(credId) {
      return { account: CREDS[credId]!.account, validFrom: "202401", validTo: "202812" };
    },
    async readEstate() {
      return structuredClone(state);
    },
    async anchorAuditRecord() {
      return { anchorTx: "22".repeat(32), anchorHash: new Uint8Array(32).fill(0x77) };
    },
    async attestClaim(_e, itemId, heir, anchor) {
      calls.attest.push({ itemId, heir: AccountAddress.toBase58(heir), anchor: hex(anchor) });
      const it = state.items.find((i) => i.id === itemId)!;
      it.attestation = { heir, proofAnchor: anchor, at: new Date(now) };
      return "33".repeat(32);
    },
    async release(_e, itemId) {
      calls.release.push(itemId);
      state.items.find((i) => i.id === itemId)!.released = true;
      return "44".repeat(32);
    },
    async openChallenge() {
      return "66".repeat(32);
    },
  };
  const store = new Store(":memory:");
  store.putSecret(ESTATE, HEIR_C, { salt: salt(0x5a), attribute: "idDocNo" });
  store.putSecret(ESTATE, BACKUP_C, { salt: salt(0x5b), attribute: "idDocNo" });
  store.putSecret(ESTATE, OTHER_C, { salt: salt(0x5c), attribute: "idDocNo" });
  const actions: ActionEntry[] = [];
  let anchorN = 0;
  const svc = new ClaimService(chain, store, "https://balcon.example", () => now, () => {}, undefined, {
    ...storeDeclines(store),
    anchor: async (h) => {
      calls.anchors.push(hex(h));
      return (++anchorN).toString(16).padStart(64, "d");
    },
    logAction: (e) => actions.push(e),
  });
  /** The owner sets a choice, and it is anchored (or not). */
  const choose = async (choice: FallbackChoice, anchored = true) => {
    const record = fallbackRecord(ESTATE, hex(HEIR_C), choice);
    store.putFallback(ESTATE, HEIR_C, record, sha256hex(record), now);
    if (anchored) await anchorFallbacks({ store, anchor: async () => "ee".repeat(32), log: () => {} });
    return sha256hex(record);
  };
  return { svc, store, calls, actions, state, choose, tick: (ms: number) => (now += ms), now: () => now };
}

async function refusal(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof ClaimRefused) return e.reason;
    throw e;
  }
  throw new Error("expected a refusal");
}

async function decline(w: ReturnType<typeof world>, presentation: unknown = { cred: HEIR_P }, itemId = 0) {
  const s = await w.svc.startClaim(ESTATE, itemId, "wc", "decline");
  return w.svc.completeDecline(s.claimId, presentation);
}

describe("decline and fallback", () => {
  it("refuses a decline when the owner set no fallback, or it is not yet anchored", async () => {
    const w = world();
    expect(await refusal(w.svc.startClaim(ESTATE, 0, "wc", "decline"))).toBe("no-fallback");
    await w.choose({ kind: "charity", account: AccountAddress.toBase58(CHARITY), label: "Testnet charity" }, false);
    expect(await refusal(w.svc.startClaim(ESTATE, 0, "wc", "decline"))).toBe("no-fallback");
  });

  it("needs a valid proof of the heir's ID, like a claim", async () => {
    const w = world();
    await w.choose({ kind: "charity", account: AccountAddress.toBase58(CHARITY), label: "Testnet charity" });
    expect(await refusal(decline(w, { cred: HEIR_P, bad: true }))).toBe("proof-invalid");
    expect(await refusal(decline(w, { cred: HEIR_P, doc: "ZZ000000" }))).toBe("no-match");
    expect(await refusal(decline(w, { cred: BACKUP_P }))).toBe("no-match");
    expect(w.store.decline(ESTATE, 0)).toBeUndefined();
    expect(w.calls.attest).toEqual([]);
  });

  it("does not let a claim's proof complete a decline, nor a decline's proof a claim", async () => {
    const w = world();
    await w.choose({ kind: "charity", account: AccountAddress.toBase58(CHARITY), label: "Testnet charity" });
    const c = await w.svc.startClaim(ESTATE, 0, "wc");
    expect(await refusal(w.svc.completeDecline(c.claimId, { cred: HEIR_P }))).toBe("unknown-claim");
    const d = await w.svc.startClaim(ESTATE, 0, "wc", "decline");
    expect(await refusal(w.svc.completeClaim(d.claimId, { cred: HEIR_P }))).toBe("unknown-claim");
  });

  it("follows the anchored charity choice: anchors the decline, then attests the charity with the decline's hash", async () => {
    const w = world();
    const fallbackHash = await w.choose({ kind: "charity", account: AccountAddress.toBase58(CHARITY), label: "Testnet charity" });
    // A later change the owner made that is not yet on-chain is not in force.
    await w.choose({ kind: "backup", commitmentHex: hex(BACKUP_C) }, false);
    const r = await decline(w);
    expect(r.fallback).toBe("charity");
    const record = declineRecord(ESTATE, 0, hex(HEIR_C), "77".repeat(32), fallbackHash);
    expect(w.calls.anchors).toEqual([sha256hex(record)]);
    expect(w.calls.attest).toEqual([{ itemId: 0, heir: AccountAddress.toBase58(CHARITY), anchor: sha256hex(record) }]);
    expect(w.store.decline(ESTATE, 0)?.fallbackRecordHash).toBe(fallbackHash);
    expect(w.actions.map((a) => a.action)).toEqual(["decline"]);
  });

  it("cannot be replayed: one decline per valuable, and each proof request is used once", async () => {
    const w = world();
    await w.choose({ kind: "backup", commitmentHex: hex(BACKUP_C) });
    const s = await w.svc.startClaim(ESTATE, 0, "wc", "decline");
    await w.svc.completeDecline(s.claimId, { cred: HEIR_P });
    expect(await refusal(w.svc.completeDecline(s.claimId, { cred: HEIR_P }))).toBe("claim-used");
    expect(await refusal(w.svc.startClaim(ESTATE, 0, "wc", "decline"))).toBe("item-declined");
    expect(w.calls.anchors).toHaveLength(1);
  });

  it("refuses a second decline started before the first completed", async () => {
    const w = world();
    await w.choose({ kind: "backup", commitmentHex: hex(BACKUP_C) });
    const a = await w.svc.startClaim(ESTATE, 0, "wc", "decline");
    const b = await w.svc.startClaim(ESTATE, 0, "wc", "decline");
    await w.svc.completeDecline(a.claimId, { cred: HEIR_P });
    expect(await refusal(w.svc.completeDecline(b.claimId, { cred: HEIR_P }))).toBe("item-declined");
  });

  it("a backup heir proves their own ID, and the valuable is released only after the waiting period", async () => {
    const w = world();
    await w.choose({ kind: "backup", commitmentHex: hex(BACKUP_C) });
    const r = await decline(w);
    expect(r.fallback).toBe("backup");
    expect(r.attestTx).toBeUndefined();
    expect(w.calls.attest).toEqual([]);

    // The heir who declined can no longer claim it; the backup heir can.
    const h = await w.svc.startClaim(ESTATE, 0, "wc");
    expect(await refusal(w.svc.completeClaim(h.claimId, { cred: HEIR_P }))).toBe("no-match");
    const b = await w.svc.startClaim(ESTATE, 0, "wc");
    const claimed = await w.svc.completeClaim(b.claimId, { cred: BACKUP_P });
    expect(claimed.heir).toBe(AccountAddress.toBase58(BACKUP));

    expect(await w.svc.releaseDue(ESTATE)).toEqual([]);
    w.tick(Number(PERIOD) - 1);
    expect(await w.svc.releaseDue(ESTATE)).toEqual([]);
    w.tick(1);
    expect(await w.svc.releaseDue(ESTATE)).toEqual([{ itemId: 0, tx: "44".repeat(32) }]);
  });

  it("a charity receives only after the waiting period", async () => {
    const w = world();
    await w.choose({ kind: "charity", account: AccountAddress.toBase58(CHARITY), label: "Testnet charity" });
    await decline(w);
    expect(await w.svc.releaseDue(ESTATE)).toEqual([]);
    w.tick(Number(PERIOD));
    expect(await w.svc.releaseDue(ESTATE)).toEqual([{ itemId: 0, tx: "44".repeat(32) }]);
    expect(w.calls.release).toEqual([0]);
  });

  it("returns it to another heir: at once if they already proved their ID, else when they do", async () => {
    const w = world();
    await w.choose({ kind: "other-heir", commitmentHex: hex(OTHER_C) });
    // The other heir has already claimed their own valuable.
    const o = await w.svc.startClaim(ESTATE, 1, "wc");
    await w.svc.completeClaim(o.claimId, { cred: OTHER_P });
    const r = await decline(w);
    expect(r.fallback).toBe("other-heir");
    expect(r.attestTx).toBeDefined();
    expect(w.calls.attest.at(-1)).toMatchObject({ itemId: 0, heir: AccountAddress.toBase58(OTHER) });

    const w2 = world();
    await w2.choose({ kind: "other-heir", commitmentHex: hex(OTHER_C) });
    const r2 = await decline(w2);
    expect(r2.attestTx).toBeUndefined();
    const c = await w2.svc.startClaim(ESTATE, 0, "wc");
    expect((await w2.svc.completeClaim(c.claimId, { cred: OTHER_P })).heir).toBe(AccountAddress.toBase58(OTHER));
  });

  it("keeps following the record a decline was made under, even if the owner changes the choice later", async () => {
    const w = world();
    await w.choose({ kind: "backup", commitmentHex: hex(BACKUP_C) });
    await decline(w);
    await w.choose({ kind: "other-heir", commitmentHex: hex(OTHER_C) });
    const c = await w.svc.startClaim(ESTATE, 0, "wc");
    expect(await refusal(w.svc.completeClaim(c.claimId, { cred: OTHER_P }))).toBe("no-match");
  });
});

describe("setting a fallback", () => {
  const deps = (over: Partial<FallbackDeps> = {}): FallbackDeps & { put: string[]; anchored: string[] } => {
    const put: string[] = [];
    const anchored: string[] = [];
    return {
      put,
      anchored,
      estateOwner: async () => OWNER,
      executor: EXECUTOR,
      yearActive: () => true,
      knowsCommitment: (_e, c) => [HEIR_C, BACKUP_C, OTHER_C].some((k) => hex(k) === hex(c)),
      putFallback: (_e, _c, record) => put.push(record),
      anchorSoon: (h) => anchored.push(h),
      limit: () => true,
      now: () => NOW,
      ...over,
    };
  };
  const owner = AccountAddress.toBase58(OWNER);
  const body = (choice: FallbackChoice) => ({ itemCommitmentHex: hex(HEIR_C), choice });

  it("records the canonical choice and starts anchoring its hash", async () => {
    const d = deps();
    const r = await setFallback(d, owner, ESTATE, body({ kind: "backup", commitmentHex: hex(BACKUP_C) }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.record).toBe(fallbackRecord(ESTATE, hex(HEIR_C), { kind: "backup", commitmentHex: hex(BACKUP_C) }));
    expect(d.anchored).toEqual([sha256hex(r.record)]);
    expect(r.record).not.toMatch(/AB123456|CD654321/);
  });

  it("refuses anyone but the owner, the same heir, unknown heirs, and the owner or executor as charity", async () => {
    const backup = { kind: "backup", commitmentHex: hex(BACKUP_C) } as const;
    expect(await setFallback(deps(), undefined, ESTATE, body(backup))).toEqual({ ok: false, reason: "not-logged-in" });
    expect(await setFallback(deps(), AccountAddress.toBase58(HEIR), ESTATE, body(backup))).toEqual({ ok: false, reason: "not-owner" });
    expect(await setFallback(deps({ yearActive: () => false }), owner, ESTATE, body(backup))).toEqual({ ok: false, reason: "year-lapsed" });
    expect(await setFallback(deps(), owner, ESTATE, body({ kind: "other-heir", commitmentHex: hex(HEIR_C) }))).toEqual({ ok: false, reason: "same-heir" });
    expect(await setFallback(deps(), owner, ESTATE, body({ kind: "backup", commitmentHex: "ab".repeat(32) }))).toEqual({ ok: false, reason: "unknown-heir" });
    for (const a of [OWNER, EXECUTOR]) {
      expect(await setFallback(deps(), owner, ESTATE, body({ kind: "charity", account: AccountAddress.toBase58(a), label: "Mine" }))).toEqual({ ok: false, reason: "charity-is-owner-or-executor" });
    }
  });
});
