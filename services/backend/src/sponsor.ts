/**
 * Sponsor service: pays transaction fees so owners need no CCD for fees.
 *
 * The sponsor key signs only what this file allows:
 *  - creating a balcon_estate instance from the deployed module that names
 *    this backend's executor;
 *  - an allowlisted owner action on an instance of that module, sent by that
 *    estate's owner;
 *  - a heartbeat check-in, submitted by the sponsor itself, only after the
 *    heartbeat signature and every contract rule are checked here first.
 * Each with an energy cap, a short expiry and per-account rate limits.
 */
import { createPublicKey, verify as ed25519Verify } from "node:crypto";
import { AccountAddress } from "@concordium/web-sdk";
import { z } from "zod";
import type { EstateRef } from "./claims.js";
import type { EstateView } from "./contract.js";

/** Owner actions the sponsor pays for, with their energy caps. */
export const SPONSORED_ENTRYPOINTS = {
  addItem: 30_000n,
  updateItem: 30_000n,
  deposit: 30_000n,
  editItems: 300_000n,
  withdraw: 30_000n,
  setHeartbeatKey: 30_000n,
  checkIn: 30_000n,
  /** Naming a backup executor: only on estates of the current module, which has it. */
  setExecutors: 30_000n,
} as const;
export type SponsoredEntrypoint = keyof typeof SPONSORED_ENTRYPOINTS;
/**
 * Edits that need a paid year. Everything else the sponsor pays for (check-in,
 * withdraw, the heartbeat key, the backup executor) keeps working after a lapse, as do heartbeats,
 * heir claims, attest and release, which never read the year at all.
 */
export const PAID_YEAR_ENTRYPOINTS: readonly SponsoredEntrypoint[] = ["editItems", "addItem", "updateItem", "deposit"];
export const INIT_ENERGY = 30_000n;
export const HEARTBEAT_ENERGY = 30_000n;
/** Largest parameter the protocol accepts (protocol 5 and later). */
export const MAX_PARAMETER_BYTES = 65_535;

const base58Account = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{50}$/);
const u64 = z.string().regex(/^\d{1,20}$/).transform(BigInt).refine((v) => v < 2n ** 64n);
const estateRef = z.object({ index: u64, subindex: u64 }).strict();
const parameterHex = z.string().regex(/^([0-9a-f]{2})*$/).max(MAX_PARAMETER_BYTES * 2);

export const SponsorRequest = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("update"),
    sender: base58Account,
    estate: estateRef,
    entrypoint: z.enum(Object.keys(SPONSORED_ENTRYPOINTS) as [SponsoredEntrypoint, ...SponsoredEntrypoint[]]),
    parameterHex,
    amountMicroCcd: u64.default(0n),
  }).strict(),
  z.object({
    kind: z.literal("init"),
    sender: base58Account,
    parameterHex,
  }).strict(),
]);
export type SponsorRequest = z.infer<typeof SponsorRequest>;

export const HeartbeatRequest = z.object({
  estate: estateRef,
  nonce: u64,
  expiryMs: u64,
  signatureHex: z.string().regex(/^[0-9a-f]{128}$/),
}).strict();
export type HeartbeatRequest = z.infer<typeof HeartbeatRequest>;

export type SponsorRefusal =
  | "not-balcon-estate"
  | "not-owner"
  | "wrong-executor"
  | "amount-not-allowed"
  | "year-lapsed"
  | "rate-limited";

export type HeartbeatRefusal =
  | "not-logged-in"
  | "not-owner"
  | "not-balcon-estate"
  | "not-active"
  | "no-heartbeat-key"
  | "overdue"
  | "bad-nonce"
  | "expired"
  | "expiry-too-far"
  | "streak-cap"
  | "bad-signature"
  | "rate-limited";

export interface SponsorChain {
  /** The module an instance was created from, or undefined if there is no such instance. */
  instanceModule(estate: EstateRef): Promise<string | undefined>;
  readEstate(estate: EstateRef): Promise<EstateView>;
}

/** Sliding-window limit per key, plus a global ceiling. */
export class RateLimiter {
  private readonly hits = new Map<string, number[]>();
  private global: number[] = [];

  constructor(
    private readonly perKey: number,
    private readonly total: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  take(key: string): boolean {
    const t = this.now();
    const since = t - this.windowMs;
    const mine = (this.hits.get(key) ?? []).filter((x) => x > since);
    this.global = this.global.filter((x) => x > since);
    if (mine.length >= this.perKey || this.global.length >= this.total) {
      this.hits.set(key, mine);
      return false;
    }
    mine.push(t);
    this.global.push(t);
    this.hits.set(key, mine);
    return true;
  }
}

export type SponsorPlan =
  | { ok: true; kind: "update"; estate: EstateRef; entrypoint: SponsoredEntrypoint; parameter: Uint8Array; amountMicroCcd: bigint; energy: bigint }
  | { ok: true; kind: "init"; parameter: Uint8Array; energy: bigint }
  | { ok: false; reason: SponsorRefusal };

/** True for Balcon's current module and the earlier ones whose estates it still serves. New estates use the current one only. */
export function isBalconModule(ref: string | undefined, d: { moduleRef: string; previousModuleRefs?: readonly string[] }): boolean {
  return ref !== undefined && (ref === d.moduleRef || (d.previousModuleRefs ?? []).includes(ref));
}

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Decides whether the sponsor pays for a request. Reads the chain; signs nothing. */
export async function planSponsorship(
  req: SponsorRequest,
  deps: {
    chain: SponsorChain;
    moduleRef: string;
    /** Earlier Balcon modules whose estates are still served. */
    previousModuleRefs?: readonly string[];
    executor: AccountAddress.Type;
    limiter: RateLimiter;
    /** True while the owner account's paid year runs. */
    yearActive(account: AccountAddress.Type): boolean;
  },
): Promise<SponsorPlan> {
  const sender = AccountAddress.fromBase58(req.sender);
  const parameter = new Uint8Array(Buffer.from(req.parameterHex, "hex"));
  if (req.kind === "init") {
    // InitParams starts with the executor's 32-byte address: only estates
    // that name this backend's executor are sponsored.
    if (parameter.length < 32 || !sameBytes(parameter.subarray(0, 32), new Uint8Array(AccountAddress.toBuffer(deps.executor)))) {
      return { ok: false, reason: "wrong-executor" };
    }
    if (!deps.yearActive(sender)) return { ok: false, reason: "year-lapsed" };
    if (!deps.limiter.take(req.sender)) return { ok: false, reason: "rate-limited" };
    return { ok: true, kind: "init", parameter, energy: INIT_ENERGY };
  }

  const moduleRef = await deps.chain.instanceModule(req.estate);
  if (!isBalconModule(moduleRef, deps)) return { ok: false, reason: "not-balcon-estate" };
  if (req.entrypoint === "setExecutors" && moduleRef !== deps.moduleRef) return { ok: false, reason: "not-balcon-estate" };
  const view = await deps.chain.readEstate(req.estate);
  if (!AccountAddress.equals(view.owner, sender)) return { ok: false, reason: "not-owner" };
  if (PAID_YEAR_ENTRYPOINTS.includes(req.entrypoint) && !deps.yearActive(sender)) return { ok: false, reason: "year-lapsed" };
  const payable = req.entrypoint === "deposit" || req.entrypoint === "editItems" || req.entrypoint === "addItem";
  if (!payable && req.amountMicroCcd !== 0n) return { ok: false, reason: "amount-not-allowed" };
  if (!deps.limiter.take(req.sender)) return { ok: false, reason: "rate-limited" };
  return {
    ok: true,
    kind: "update",
    estate: req.estate,
    entrypoint: req.entrypoint,
    parameter,
    amountMicroCcd: req.amountMicroCcd,
    energy: SPONSORED_ENTRYPOINTS[req.entrypoint],
  };
}

const HEARTBEAT_DOMAIN = new TextEncoder().encode("balcon:heartbeat:v1");
/** A heartbeat may be signed at most this far ahead of its expiry. */
export const MAX_HEARTBEAT_EXPIRY_MS = 10 * 60_000;

/** Same bytes as the contract's heartbeat_message. */
export function heartbeatMessage(estate: EstateRef, nonce: bigint, expiryMs: bigint): Uint8Array {
  const out = Buffer.alloc(HEARTBEAT_DOMAIN.length + 32);
  Buffer.from(HEARTBEAT_DOMAIN).copy(out, 0);
  let o = HEARTBEAT_DOMAIN.length;
  for (const v of [estate.index, estate.subindex, nonce, expiryMs]) {
    out.writeBigUInt64LE(v, o);
    o += 8;
  }
  return new Uint8Array(out);
}

/** Verifies a raw Ed25519 signature with a raw 32-byte public key. */
export function verifyEd25519(publicKey: Uint8Array, message: Uint8Array, signature: Uint8Array): boolean {
  if (publicKey.length !== 32 || signature.length !== 64) return false;
  const key = createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: Buffer.from(publicKey).toString("base64url") }, format: "jwk" });
  return ed25519Verify(null, message, key, signature);
}

/**
 * Checks a heartbeat against every rule heartbeatCheckIn enforces, so the
 * sponsor never pays for a call the contract would reject. One-tap check-ins
 * also need the owner's passkey session: the device key alone is not enough.
 */
export async function checkHeartbeat(
  req: HeartbeatRequest,
  deps: { chain: SponsorChain; moduleRef: string; previousModuleRefs?: readonly string[]; limiter: RateLimiter; now: () => number },
  sessionAccount: string | undefined,
): Promise<{ ok: true } | { ok: false; reason: HeartbeatRefusal }> {
  const refuse = (reason: HeartbeatRefusal) => ({ ok: false as const, reason });
  if (!sessionAccount) return refuse("not-logged-in");
  if (!isBalconModule(await deps.chain.instanceModule(req.estate), deps)) return refuse("not-balcon-estate");
  const v = await deps.chain.readEstate(req.estate);
  if (AccountAddress.toBase58(v.owner) !== sessionAccount) return refuse("not-owner");
  const now = BigInt(deps.now());
  if (v.status.kind !== "Active") return refuse("not-active");
  if (!v.heartbeatKey) return refuse("no-heartbeat-key");
  if (now > BigInt(v.lastCheckin.getTime()) + v.checkinIntervalMs) return refuse("overdue");
  if (req.nonce !== v.heartbeatNonce) return refuse("bad-nonce");
  // A margin so the expiry still holds when the transaction lands in a block.
  if (now + 30_000n >= req.expiryMs) return refuse("expired");
  if (req.expiryMs > now + BigInt(MAX_HEARTBEAT_EXPIRY_MS)) return refuse("expiry-too-far");
  if (v.heartbeatStreak >= v.maxHeartbeatStreak) return refuse("streak-cap");
  const msg = heartbeatMessage(req.estate, req.nonce, req.expiryMs);
  if (!verifyEd25519(v.heartbeatKey, msg, new Uint8Array(Buffer.from(req.signatureHex, "hex")))) return refuse("bad-signature");
  if (!deps.limiter.take(`${req.estate.index}:${req.estate.subindex}`)) return refuse("rate-limited");
  return { ok: true };
}
