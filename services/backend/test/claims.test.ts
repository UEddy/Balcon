import { describe, expect, it } from "vitest";
import { AccountAddress } from "@concordium/web-sdk";
import {
  ClaimRefused,
  ClaimService,
  OPEN_MARGIN_MS,
  CompleteClaimBody,
  credentialValidInMonth,
  type CheckedCredential,
  type ClaimChain,
  type EstateRef,
  type NomineeSecret,
  type PresentationCheck,
} from "../src/claims.js";
import { nomineeCommitment } from "../src/commitment.js";
import type { EstateItem, EstateView } from "../src/contract.js";

const addr = (n: number) => AccountAddress.fromBuffer(new Uint8Array(32).fill(n).buffer);
const OWNER = addr(1);
const EXECUTOR = addr(2);
const HEIR = addr(3);
const STRANGER = addr(4);
const ESTATE: EstateRef = { index: 9000n, subindex: 0n };
const SALT = new Uint8Array(32).fill(0x5a);
const DOC = "AB123456";
const NOW = Date.UTC(2026, 11, 7, 12, 0, 0);
const HEIR_CRED = "aa".repeat(48);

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

function view(over: Partial<EstateView> = {}): EstateView {
  return {
    owner: OWNER,
    executor: EXECUTOR,
    checkinIntervalMs: 180_000n,
    challengePeriodMs: 120_000n,
    lastCheckin: new Date(NOW - 600_000),
    status: { kind: "Challenge", since: new Date(NOW - 60_000) },
    items: [item()],
    heartbeatKey: undefined,
    heartbeatNonce: 0n,
    heartbeatStreak: 0,
    maxHeartbeatStreak: 2,
    ...over,
  };
}

/** A fake chain that records every write. */
function fakeChain(opts: {
  views?: EstateView[];
  check?: PresentationCheck;
  credentials?: Record<string, { account: AccountAddress.Type; validFrom: string; validTo: string }>;
} = {}) {
  const views = opts.views ?? [view()];
  let reads = 0;
  const calls = { attest: [] as { itemId: number; heir: string; anchor: string }[], release: [] as number[], audit: 0, requests: [] as unknown[], opened: 0 };
  const chain: ClaimChain = {
    async anchorRequest(args) {
      calls.requests.push(args);
      return { request: { req: args.attribute }, anchorTx: "11".repeat(32) };
    },
    async checkPresentation() {
      return opts.check ?? { ok: true, credentials: [{ kind: "account", credId: HEIR_CRED, revealed: { idDocNo: DOC } }], auditRecord: { record: 1 } };
    },
    async credentialInfo(credId) {
      const c = (opts.credentials ?? { [HEIR_CRED]: { account: HEIR, validFrom: "202401", validTo: "202812" } })[credId];
      if (!c) throw new Error("unknown credential");
      return c;
    },
    async readEstate() {
      return views[Math.min(reads++, views.length - 1)]!;
    },
    async anchorAuditRecord() {
      calls.audit += 1;
      return { anchorTx: "22".repeat(32), anchorHash: new Uint8Array(32).fill(0x77) };
    },
    async attestClaim(_e, itemId, heir, anchor) {
      calls.attest.push({ itemId, heir: AccountAddress.toBase58(heir), anchor: Buffer.from(anchor).toString("hex") });
      return "33".repeat(32);
    },
    async release(_e, itemId) {
      calls.release.push(itemId);
      return "44".repeat(32);
    },
    async openChallenge() {
      calls.opened += 1;
      return "66".repeat(32);
    },
  };
  return { chain, calls };
}

const secrets = (s: NomineeSecret | undefined = { salt: SALT, attribute: "idDocNo" }) => ({ get: () => s });

async function claim(chainOpts: Parameters<typeof fakeChain>[0] = {}, secret?: NomineeSecret, now = () => NOW) {
  const { chain, calls } = fakeChain(chainOpts);
  const svc = new ClaimService(chain, secrets(secret), "https://balcon.example", now);
  const started = await svc.startClaim(ESTATE, 0, "wc-topic");
  return { svc, calls, started };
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

const account = (revealed: Record<string, string>, credId = HEIR_CRED): CheckedCredential => ({ kind: "account", credId, revealed });

describe("heir claim", () => {
  it("attests the account that owns the proven credential, with the audit anchor hash", async () => {
    const { svc, calls, started } = await claim();
    const r = await svc.completeClaim(started.claimId, {});
    expect(r.heir).toBe(AccountAddress.toBase58(HEIR));
    expect(calls.attest).toEqual([{ itemId: 0, heir: AccountAddress.toBase58(HEIR), anchor: "77".repeat(32) }]);
    expect(calls.audit).toBe(1);
    expect(r.requestAnchorTx).toBe("11".repeat(32));
  });

  it("reports the estate after a successful attestation only", async () => {
    const seen: EstateRef[] = [];
    const ok = fakeChain();
    const svc = new ClaimService(ok.chain, secrets(), "r", () => NOW, (e) => seen.push(e));
    await svc.completeClaim((await svc.startClaim(ESTATE, 0, "t")).claimId, {});
    const bad = fakeChain({ check: { ok: true, credentials: [account({ idDocNo: "NOPE1" })], auditRecord: {} } });
    const svc2 = new ClaimService(bad.chain, secrets(), "r", () => NOW, (e) => seen.push(e));
    await refusal(svc2.completeClaim((await svc2.startClaim(ESTATE, 0, "t")).claimId, {}));
    expect(seen).toEqual([ESTATE]);
  });

  it("asks for a reveal of the attribute the owner committed to", async () => {
    const { calls } = await claim({}, { salt: SALT, attribute: "nationalIdNo" });
    expect(calls.requests[0]).toMatchObject({ attribute: "nationalIdNo", resourceId: "https://balcon.example", connectionId: "wc-topic" });
  });

  it("refuses an impostor whose document number does not match, and attests nothing", async () => {
    const { svc, calls, started } = await claim({ check: { ok: true, credentials: [account({ idDocNo: "ZZ999999" })], auditRecord: {} } });
    expect(await refusal(svc.completeClaim(started.claimId, {}))).toBe("no-match");
    expect(calls.attest).toEqual([]);
  });

  it("pays out to the credential's account even when someone else's account is offered", async () => {
    // The payout account cannot be supplied: the body schema refuses extra fields...
    expect(CompleteClaimBody.safeParse({ claimId: crypto.randomUUID(), presentation: {}, payoutAccount: AccountAddress.toBase58(STRANGER) }).success).toBe(false);
    expect(CompleteClaimBody.safeParse({ claimId: crypto.randomUUID(), presentation: {} }).success).toBe(true);
    // ...and the attested heir is whoever owns the proven credential.
    const { svc, calls, started } = await claim({ credentials: { [HEIR_CRED]: { account: HEIR, validFrom: "202401", validTo: "202812" } } });
    await svc.completeClaim(started.claimId, { payoutAccount: AccountAddress.toBase58(STRANGER) });
    expect(calls.attest[0]?.heir).toBe(AccountAddress.toBase58(HEIR));
  });

  it("refuses a presentation the SDK check rejects, with a reason the page can explain", async () => {
    const cases: [string, string][] = [
      ['Request statement does not include "identity" source', "identity-credential"],
      ["One or more credentials included in the presentation is not active.", "credential-expired"],
      ["Mismatch found when comparing atomic statements for verification/presentation request.", "statement-mismatch"],
      ["Verification request anchor not finalized", "anchor-not-found"],
      ["signature check failed", "proof-invalid"],
    ];
    for (const [error, reason] of cases) {
      const { svc, calls, started } = await claim({ check: { ok: false, error } });
      expect(await refusal(svc.completeClaim(started.claimId, {}))).toBe(reason);
      expect(calls.attest).toEqual([]);
    }
  });

  it("refuses a credential whose validity ended before this month", async () => {
    const { svc, calls, started } = await claim({ credentials: { [HEIR_CRED]: { account: HEIR, validFrom: "202001", validTo: "202611" } } });
    expect(await refusal(svc.completeClaim(started.claimId, {}))).toBe("credential-expired");
    expect(calls.attest).toEqual([]);
  });

  it("checks credential validity by month, inclusive, in UTC", () => {
    const dec = new Date(Date.UTC(2026, 11, 31, 23, 59));
    expect(credentialValidInMonth("202001", "202612", dec)).toBe(true);
    expect(credentialValidInMonth("202001", "202611", dec)).toBe(false);
    expect(credentialValidInMonth("202701", "202812", dec)).toBe(false);
    expect(credentialValidInMonth("2020-1", "202812", dec)).toBe(false);
  });

  it("refuses an identity-only proof, since it names no account to pay", async () => {
    const { svc, started } = await claim({ check: { ok: true, credentials: [{ kind: "identity", revealed: { idDocNo: DOC } }], auditRecord: {} } });
    expect(await refusal(svc.completeClaim(started.claimId, {}))).toBe("identity-credential");
  });

  it("refuses a proof with two credentials", async () => {
    const { svc, started } = await claim({ check: { ok: true, credentials: [account({ idDocNo: DOC }), account({ idDocNo: DOC }, "bb".repeat(48))], auditRecord: {} } });
    expect(await refusal(svc.completeClaim(started.claimId, {}))).toBe("need-one-account-credential");
  });

  it("binds the attribute tag: revealing idDocNo does not satisfy a nationalIdNo commitment", async () => {
    const committed = item({ nomineeCommitment: nomineeCommitment(SALT, "nationalIdNo", DOC) });
    const { svc, started } = await claim({ views: [view({ items: [committed] })] }, { salt: SALT, attribute: "nationalIdNo" });
    expect(await refusal(svc.completeClaim(started.claimId, {}))).toBe("attribute-missing");
  });

  it("refuses when the owner checked in after the claim started", async () => {
    const { svc, calls, started } = await claim({ views: [view(), view({ status: { kind: "Active" } })] });
    expect(await refusal(svc.completeClaim(started.claimId, {}))).toBe("estate-not-in-challenge");
    expect(calls.attest).toEqual([]);
  });

  it("refuses to start a claim while the estate is active, or for a released or attested item", async () => {
    for (const [v, reason] of [
      [view({ status: { kind: "Active" } }), "estate-not-in-challenge"],
      [view({ items: [item({ released: true })] }), "item-released"],
      [view({ items: [item({ attestation: { heir: HEIR, proofAnchor: new Uint8Array(32), at: new Date(NOW) } })] }), "item-attested"],
      [view({ items: [] }), "item-not-found"],
    ] as const) {
      const svc = new ClaimService(fakeChain({ views: [v] }).chain, secrets(), "r", () => NOW);
      expect(await refusal(svc.startClaim(ESTATE, 0, "t"))).toBe(reason);
    }
  });

  it("refuses when the proven account is the owner or the executor", async () => {
    for (const who of [OWNER, EXECUTOR]) {
      const { svc, calls, started } = await claim({ credentials: { [HEIR_CRED]: { account: who, validFrom: "202401", validTo: "202812" } } });
      expect(await refusal(svc.completeClaim(started.claimId, {}))).toBe("heir-is-owner-or-executor");
      expect(calls.attest).toEqual([]);
    }
  });

  it("uses each anchored request once, even after a refusal", async () => {
    const { svc, started } = await claim({ check: { ok: true, credentials: [account({ idDocNo: "WRONG1" })], auditRecord: {} } });
    expect(await refusal(svc.completeClaim(started.claimId, {}))).toBe("no-match");
    expect(await refusal(svc.completeClaim(started.claimId, {}))).toBe("claim-used");
  });

  it("refuses an unknown or expired claim", async () => {
    let t = NOW;
    const { svc, started } = await claim({}, undefined, () => t);
    expect(await refusal(svc.completeClaim(crypto.randomUUID(), {}))).toBe("unknown-claim");
    t = NOW + 16 * 60_000;
    expect(await refusal(svc.completeClaim(started.claimId, {}))).toBe("claim-expired");
  });

  it("refuses to start a claim for an item with no stored secret", async () => {
    const svc = new ClaimService(fakeChain().chain, { get: () => undefined }, "r", () => NOW);
    expect(await refusal(svc.startClaim(ESTATE, 0, "t"))).toBe("no-secret");
  });

  it("refuses a rate-limited start before anchoring anything", async () => {
    const fake = fakeChain();
    const keys: string[] = [];
    const svc = new ClaimService(fake.chain, secrets(), "r", () => NOW, undefined, undefined, undefined, (k) => (keys.push(k), false));
    expect(await refusal(svc.startClaim(ESTATE, 0, "t"))).toBe("rate-limited");
    expect(keys).toEqual([`${ESTATE.index},${ESTATE.subindex}:0`]);
    expect(fake.calls.requests).toHaveLength(0);
  });
});

describe("pending claims across a restart", () => {
  it("completes a claim started before a restart, once, and not after it expires", async () => {
    const { Store } = await import("../src/store.js");
    const store = new Store(":memory:");
    let now = NOW;
    const a = fakeChain();
    const before = new ClaimService(a.chain, secrets(), "r", () => now);
    before.pendingStore = store.pendingClaims(() => now);
    const started = await before.startClaim(ESTATE, 0, "t");
    // A new process: same database, empty memory.
    const after = new ClaimService(a.chain, secrets(), "r", () => now);
    after.pendingStore = store.pendingClaims(() => now);
    expect((await after.completeClaim(started.claimId, {})).heir).toBe(AccountAddress.toBase58(HEIR));
    const again = new ClaimService(a.chain, secrets(), "r", () => now);
    again.pendingStore = store.pendingClaims(() => now);
    expect(await refusal(again.completeClaim(started.claimId, {}))).toBe("unknown-claim");
    const late = await before.startClaim(ESTATE, 0, "t");
    now += 16 * 60_000;
    const restarted = new ClaimService(a.chain, secrets(), "r", () => now);
    restarted.pendingStore = store.pendingClaims(() => now);
    expect(await refusal(restarted.completeClaim(late.claimId, {}))).toBe("unknown-claim");
  });
});

describe("ready check", () => {
  const active = view({ status: { kind: "Active" } });

  it("tells a matching heir they are ready while the owner still checks in, and attests, anchors and pays nothing", async () => {
    const { chain, calls } = fakeChain({ views: [active] });
    const svc = new ClaimService(chain, secrets(), "r", () => NOW);
    const started = await svc.startClaim(ESTATE, 0, "t", "ready");
    expect(calls.requests[0]).toMatchObject({ contextString: expect.stringContaining("Balcon ready") });
    expect(await svc.completeReady(started.claimId, {})).toEqual({ ready: true, account: AccountAddress.toBase58(HEIR), requestAnchorTx: "11".repeat(32) });
    expect(calls.attest).toEqual([]);
    expect(calls.audit).toBe(0);
  });

  it("works during claims too, and refuses a different ID with no-match", async () => {
    const { chain } = fakeChain({ check: { ok: true, credentials: [account({ idDocNo: "ZZ999999" })], auditRecord: {} } });
    const svc = new ClaimService(chain, secrets(), "r", () => NOW);
    expect(await refusal(svc.completeReady((await svc.startClaim(ESTATE, 0, "t", "ready")).claimId, {}))).toBe("no-match");
  });

  it("a ready check's proof cannot complete a claim, nor a claim's a ready check", async () => {
    const { chain, calls } = fakeChain();
    const svc = new ClaimService(chain, secrets(), "r", () => NOW);
    const ready = await svc.startClaim(ESTATE, 0, "t", "ready");
    expect(await refusal(svc.completeClaim(ready.claimId, {}))).toBe("unknown-claim");
    const real = await svc.startClaim(ESTATE, 0, "t");
    expect(await refusal(svc.completeReady(real.claimId, {}))).toBe("unknown-claim");
    expect(calls.attest).toEqual([]);
  });

  it("refuses once the valuable is attested or released, or everything is handed over", async () => {
    for (const [v, reason] of [
      [view({ status: { kind: "Settled" } }), "estate-settled"],
      [view({ items: [item({ released: true })] }), "item-released"],
      [view({ status: { kind: "Active" }, items: [item({ attestation: { heir: HEIR, proofAnchor: new Uint8Array(32), at: new Date(NOW) } })] }), "item-attested"],
    ] as const) {
      const { chain } = fakeChain({ views: [v] });
      expect(await refusal(new ClaimService(chain, secrets(), "r", () => NOW).startClaim(ESTATE, 0, "t", "ready"))).toBe(reason);
    }
  });
});

describe("reopen from another browser", () => {
  const claimed = (heir = HEIR, released = true) =>
    view({ status: { kind: "Settled" }, items: [item({ released, attestation: { heir, proofAnchor: new Uint8Array(32), at: new Date(NOW) } })] });

  it("gives the attested heir a new handover key after the same proof, and changes nothing on-chain", async () => {
    const { chain, calls } = fakeChain({ views: [claimed()] });
    const issued: string[] = [];
    const svc = new ClaimService(chain, secrets(), "r", () => NOW, () => {}, (_e, id, heir) => (issued.push(`${id}:${heir}`), "ab".repeat(32)));
    const started = await svc.startClaim(ESTATE, 0, "t", "reopen");
    expect(calls.requests[0]).toMatchObject({ contextString: expect.stringContaining("Balcon reopen") });
    expect(await svc.completeReopen(started.claimId, {})).toEqual({ reopened: true, account: AccountAddress.toBase58(HEIR), accessToken: "ab".repeat(32), requestAnchorTx: "11".repeat(32) });
    expect(issued).toEqual([`0:${AccountAddress.toBase58(HEIR)}`]);
    expect(calls.attest).toEqual([]);
    expect(calls.audit).toBe(0);
  });

  it("gives no key when the proof's account is not the one the contract attested", async () => {
    const { chain } = fakeChain({ views: [claimed(addr(9))] });
    const svc = new ClaimService(chain, secrets(), "r", () => NOW, () => {}, () => "ab".repeat(32));
    expect(await refusal(svc.completeReopen((await svc.startClaim(ESTATE, 0, "t", "reopen")).claimId, {}))).toBe("not-your-item");
  });

  it("refuses a valuable nobody has claimed, and a claim's proof cannot reopen", async () => {
    const { chain } = fakeChain({ views: [view({ status: { kind: "Challenge", since: new Date(NOW - 60_000) } })] });
    const svc = new ClaimService(chain, secrets(), "r", () => NOW, () => {}, () => "ab".repeat(32));
    expect(await refusal(svc.startClaim(ESTATE, 0, "t", "reopen"))).toBe("not-claimed");
    const real = await svc.startClaim(ESTATE, 0, "t");
    expect(await refusal(svc.completeReopen(real.claimId, {}))).toBe("unknown-claim");
  });
});

describe("release", () => {
  const attested = (id: number, at: number, released = false) =>
    item({ id, released, attestation: { heir: HEIR, proofAnchor: new Uint8Array(32), at: new Date(at) } });

  it("releases only attested items whose challenge period has passed", async () => {
    const v = view({ items: [attested(0, NOW - 120_000), attested(1, NOW - 119_999), item({ id: 2 }), attested(3, NOW - 999_999, true)] });
    const { chain, calls } = fakeChain({ views: [v] });
    const done = await new ClaimService(chain, secrets(), "r", () => NOW).releaseDue(ESTATE);
    expect(done.map((d) => d.itemId)).toEqual([0]);
    expect(calls.release).toEqual([0]);
  });

  it("releases nothing once the owner has checked in", async () => {
    const { chain, calls } = fakeChain({ views: [view({ status: { kind: "Active" }, items: [attested(0, NOW - 999_999)] })] });
    expect(await new ClaimService(chain, secrets(), "r", () => NOW).releaseDue(ESTATE)).toEqual([]);
    expect(calls.release).toEqual([]);
  });
});

describe("opening claims", () => {
  const active = (lastCheckinMs: number) => view({ status: { kind: "Active" }, lastCheckin: new Date(lastCheckinMs) });
  const interval = Number(view().checkinIntervalMs);

  it("sends openChallenge only once the deadline plus the margin has passed", async () => {
    const early = fakeChain({ views: [active(NOW - interval - OPEN_MARGIN_MS)] });
    expect(await refusal(new ClaimService(early.chain, secrets(), "r", () => NOW).openClaims(ESTATE))).toBe("check-in-not-missed");
    expect(early.calls.opened).toBe(0);

    const late = fakeChain({ views: [active(NOW - interval - OPEN_MARGIN_MS - 1)] });
    expect(await new ClaimService(late.chain, secrets(), "r", () => NOW).openClaims(ESTATE)).toEqual({ opened: true, tx: "66".repeat(32) });
    expect(late.calls.opened).toBe(1);
  });

  it("does nothing when claims are already open, and refuses once everything is handed over", async () => {
    const open = fakeChain();
    expect(await new ClaimService(open.chain, secrets(), "r", () => NOW).openClaims(ESTATE)).toEqual({ opened: false });
    const settled = fakeChain({ views: [view({ status: { kind: "Settled" } })] });
    expect(await refusal(new ClaimService(settled.chain, secrets(), "r", () => NOW).openClaims(ESTATE))).toBe("estate-settled");
    expect(open.calls.opened + settled.calls.opened).toBe(0);
  });
});
