import { generateKeyPairSync, sign } from "node:crypto";
import { describe, expect, it } from "vitest";
import { AccountAddress } from "@concordium/web-sdk";
import type { EstateView } from "../src/contract.js";
import {
  HeartbeatRequest,
  RateLimiter,
  SponsorRequest,
  checkHeartbeat,
  heartbeatMessage,
  planSponsorship,
  verifyEd25519,
  type SponsorChain,
} from "../src/sponsor.js";

const addr = (n: number) => AccountAddress.fromBuffer(new Uint8Array(32).fill(n).buffer);
const b58 = (n: number) => AccountAddress.toBase58(addr(n));
const OWNER = 1, EXECUTOR = 2, STRANGER = 3;
const MODULE = "cd".repeat(32);
const ESTATE = { index: 7001n, subindex: 0n };
const NOW = 1_765_000_000_000;

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const RAW_PUB = new Uint8Array(Buffer.from(publicKey.export({ format: "jwk" }).x!, "base64url"));

function view(over: Partial<EstateView> = {}): EstateView {
  return {
    owner: addr(OWNER), executor: addr(EXECUTOR), checkinIntervalMs: 180_000n, challengePeriodMs: 120_000n,
    lastCheckin: new Date(NOW - 60_000), status: { kind: "Active" }, items: [],
    heartbeatKey: RAW_PUB, heartbeatNonce: 3n, heartbeatStreak: 0, maxHeartbeatStreak: 2, ...over,
  };
}
const chain = (v: EstateView = view(), module: string | undefined = MODULE): SponsorChain => ({
  instanceModule: async () => module,
  readEstate: async () => v,
});
const limiter = () => new RateLimiter(5, 100, 3_600_000, () => NOW);
const deps = (over: Partial<Parameters<typeof planSponsorship>[1]> = {}) => ({ chain: chain(), moduleRef: MODULE, executor: addr(EXECUTOR), limiter: limiter(), yearActive: () => true, ...over });
const update = (over: Record<string, unknown> = {}) =>
  SponsorRequest.parse({ kind: "update", sender: b58(OWNER), estate: { index: "7001", subindex: "0" }, entrypoint: "checkIn", parameterHex: "", ...over });

describe("sponsor policy", () => {
  it("sponsors an allowlisted action sent by the estate's owner, with its energy cap", async () => {
    expect(await planSponsorship(update(), deps())).toMatchObject({ ok: true, kind: "update", entrypoint: "checkIn", energy: 30_000n });
    expect(await planSponsorship(update({ entrypoint: "editItems", parameterHex: "00", amountMicroCcd: "5000000" }), deps())).toMatchObject({ ok: true, energy: 300_000n, amountMicroCcd: 5_000_000n });
  });

  it("refuses a sender who is not the owner", async () => {
    expect(await planSponsorship(update({ sender: b58(STRANGER) }), deps())).toEqual({ ok: false, reason: "not-owner" });
  });

  it("refuses an instance of any other module, or no instance at all", async () => {
    expect(await planSponsorship(update(), deps({ chain: chain(view(), "ee".repeat(32)) }))).toEqual({ ok: false, reason: "not-balcon-estate" });
    expect(await planSponsorship(update(), deps({ chain: { ...chain(), instanceModule: async () => undefined } }))).toEqual({ ok: false, reason: "not-balcon-estate" });
  });

  it("refuses executor and anyone-callable entrypoints, and unknown fields", () => {
    for (const entrypoint of ["attestClaim", "release", "revokeAttestation", "openChallenge", "heartbeatCheckIn", "view"]) {
      expect(SponsorRequest.safeParse({ kind: "update", sender: b58(OWNER), estate: { index: "1", subindex: "0" }, entrypoint, parameterHex: "" }).success).toBe(false);
    }
    expect(SponsorRequest.safeParse({ kind: "update", sender: b58(OWNER), estate: { index: "1", subindex: "0" }, entrypoint: "checkIn", parameterHex: "", energy: "9999999" }).success).toBe(false);
  });

  it("refuses CCD attached to a non-payable action", async () => {
    expect(await planSponsorship(update({ amountMicroCcd: "1" }), deps())).toEqual({ ok: false, reason: "amount-not-allowed" });
  });

  it("refuses a parameter over the protocol limit", () => {
    expect(SponsorRequest.safeParse({ kind: "init", sender: b58(OWNER), parameterHex: "00".repeat(65_536) }).success).toBe(false);
  });

  it("sponsors creating an estate only when it names this backend's executor", async () => {
    const withExec = (n: number) => Buffer.concat([Buffer.alloc(32, n), Buffer.alloc(20)]).toString("hex");
    expect(await planSponsorship(SponsorRequest.parse({ kind: "init", sender: b58(OWNER), parameterHex: withExec(EXECUTOR) }), deps())).toMatchObject({ ok: true, kind: "init" });
    expect(await planSponsorship(SponsorRequest.parse({ kind: "init", sender: b58(OWNER), parameterHex: withExec(STRANGER) }), deps())).toEqual({ ok: false, reason: "wrong-executor" });
  });

  it("rate-limits per account and overall", async () => {
    const d = deps();
    for (let i = 0; i < 5; i++) expect((await planSponsorship(update(), d)).ok).toBe(true);
    expect(await planSponsorship(update(), d)).toEqual({ ok: false, reason: "rate-limited" });
    let t = NOW;
    const l = new RateLimiter(5, 2, 1000, () => t);
    expect([l.take("a"), l.take("b"), l.take("c")]).toEqual([true, true, false]);
    t += 1001;
    expect(l.take("c")).toBe(true);
  });
});

describe("heartbeat", () => {
  const signed = (nonce: bigint, expiryMs: bigint, estate = ESTATE) =>
    HeartbeatRequest.parse({
      estate: { index: String(estate.index), subindex: String(estate.subindex) },
      nonce: String(nonce),
      expiryMs: String(expiryMs),
      signatureHex: sign(null, heartbeatMessage(estate, nonce, expiryMs), privateKey).toString("hex"),
    });
  const hdeps = (v: EstateView = view(), now = NOW) => ({ chain: chain(v), moduleRef: MODULE, limiter: limiter(), now: () => now });
  const EXP = BigInt(NOW + 5 * 60_000);

  it("builds the same message bytes as the contract", () => {
    const m = heartbeatMessage({ index: 1n, subindex: 2n }, 3n, 4n);
    const le = (n: number) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
    expect(Buffer.from(m).equals(Buffer.concat([Buffer.from("balcon:heartbeat:v1"), le(1), le(2), le(3), le(4)]))).toBe(true);
  });

  it("accepts a correctly signed heartbeat that meets every contract rule", async () => {
    expect(await checkHeartbeat(signed(3n, EXP), hdeps(), b58(OWNER))).toEqual({ ok: true });
  });

  it("needs the owner's passkey session", async () => {
    expect(await checkHeartbeat(signed(3n, EXP), hdeps(), undefined)).toEqual({ ok: false, reason: "not-logged-in" });
    expect(await checkHeartbeat(signed(3n, EXP), hdeps(), b58(STRANGER))).toEqual({ ok: false, reason: "not-owner" });
  });

  it("refuses a signature by another key, or over another estate", async () => {
    const other = generateKeyPairSync("ed25519");
    const req = { ...signed(3n, EXP), signatureHex: sign(null, heartbeatMessage(ESTATE, 3n, EXP), other.privateKey).toString("hex") };
    expect(await checkHeartbeat(req, hdeps(), b58(OWNER))).toEqual({ ok: false, reason: "bad-signature" });
    const otherEstate = { ...signed(3n, EXP, { index: 7002n, subindex: 0n }), estate: ESTATE };
    expect(await checkHeartbeat(otherEstate, hdeps(), b58(OWNER))).toEqual({ ok: false, reason: "bad-signature" });
  });

  it("refuses each state the contract would reject", async () => {
    const cases: [EstateView, bigint, bigint, string][] = [
      [view({ status: { kind: "Challenge", since: new Date(NOW) } }), 3n, EXP, "not-active"],
      [view({ heartbeatKey: undefined }), 3n, EXP, "no-heartbeat-key"],
      [view({ lastCheckin: new Date(NOW - 180_001) }), 3n, EXP, "overdue"],
      [view(), 2n, EXP, "bad-nonce"],
      [view(), 3n, BigInt(NOW + 10_000), "expired"],
      [view(), 3n, BigInt(NOW + 11 * 60_000), "expiry-too-far"],
      [view({ heartbeatStreak: 2 }), 3n, EXP, "streak-cap"],
    ];
    for (const [v, nonce, exp, reason] of cases) {
      expect(await checkHeartbeat(signed(nonce, exp), hdeps(v), b58(OWNER)), reason).toEqual({ ok: false, reason });
    }
  });

  it("verifies raw Ed25519 signatures and rejects malformed inputs", () => {
    const msg = new Uint8Array([1, 2, 3]);
    const sig = new Uint8Array(sign(null, msg, privateKey));
    expect(verifyEd25519(RAW_PUB, msg, sig)).toBe(true);
    expect(verifyEd25519(RAW_PUB, new Uint8Array([1, 2, 4]), sig)).toBe(false);
    expect(verifyEd25519(RAW_PUB.subarray(1), msg, sig)).toBe(false);
  });
});
