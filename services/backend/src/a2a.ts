/**
 * Agent to agent: other agents may ask the public status of one Balcon
 * estate's claims, and pay a small fee for each answer over x402.
 *
 * Who may ask: an agent with a valid "Verified by Concordium" badge on
 * testnet, checked against Concordium's Agent Registry service (badge_valid,
 * status Active, network testnet). The caller names its badge in X-Agent-Badge.
 *
 * How it pays, and proves the badge is its own: an unpaid request gets 402
 * with the terms. The caller sends the fee from the badge's agent wallet (the
 * owner account if no agent wallet is set), with a memo naming its badge and
 * the estate, then retries with a base64 Payment Payload carrying the
 * transaction hash. Balcon checks on-chain that the transfer is finalized,
 * went to the executor, moved exactly the fee, came from that wallet and
 * carries that memo, and counts each payment once.
 *
 * What it answers: whether claims are open, and per valuable only waiting,
 * open, claimed, declined or released. Never amounts, accounts, names,
 * commitments or notes. Each answer's SHA-256 goes into the action log.
 */
import { createHash } from "node:crypto";
import { AccountAddress, CcdAmount } from "@concordium/web-sdk";
import type { PaymentRequired, PaymentRequirements, SettleResponse } from "@x402/core/types";
import type { EstateRef } from "./claims.js";
import type { EstateView } from "./contract.js";
import type { ActionEntry } from "./heirChat.js";
import { CONCORDIUM_TESTNET_CAIP2, MAX_TIMEOUT_SECONDS, SCHEME, X402_VERSION, decodePayment } from "./x402.js";
import { checkFeeTransfer, type ChainReader } from "./yearFee.js";

export const DEFAULT_REGISTRY_URL = "https://agent-registry-mcp.concordium.com";
export const BADGE_HEADER = "x-agent-badge";
export const BADGE_RE = /^[1-9A-HJ-NP-Za-km-z]{6,64}$/;
const ACCOUNT_RE = /^[1-9A-HJ-NP-Za-km-z]{50}$/;

// The Agent Registry

export interface VerifiedBadge {
  badge: string;
  /** The account that must pay: the agent wallet, else the badge's owner. */
  wallet: string;
}

export interface Registry {
  /** GET /v1/check-badge/{badge}: the service's verdict. */
  check(badge: string): Promise<{ badge_valid?: unknown }>;
  /** GET /v1/get-badge-JSON/{badge}: the badge's network, status and accounts. */
  badge(badge: string): Promise<{ network?: unknown; status?: unknown; owner_account?: unknown; agent_wallet?: unknown }>;
}

/** Plain fetch client for the Agent Registry's public REST API (no auth, rate-limited per IP). */
export function registryClient(baseUrl = DEFAULT_REGISTRY_URL, fetchImpl: typeof fetch = fetch): Registry {
  const get = async (path: string) => {
    const r = await fetchImpl(`${baseUrl}${path}`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
    if (!r.ok) throw new Error(`agent registry answered ${r.status}`);
    return (await r.json()) as Record<string, unknown>;
  };
  return {
    check: (badge) => get(`/v1/check-badge/${encodeURIComponent(badge)}`),
    badge: (badge) => get(`/v1/get-badge-JSON/${encodeURIComponent(badge)}`),
  };
}

/** Checks badges with the registry, keeping verdicts for a while so each question does not cost two registry calls. */
export class BadgeVerifier {
  private readonly cache = new Map<string, { verdict: VerifiedBadge | undefined; until: number }>();
  constructor(
    private readonly registry: Registry,
    private readonly now: () => number = Date.now,
    private readonly okTtlMs = 10 * 60_000,
    private readonly badTtlMs = 60_000,
  ) {}

  async verify(badge: string): Promise<VerifiedBadge | undefined> {
    const hit = this.cache.get(badge);
    if (hit && hit.until > this.now()) return hit.verdict;
    const check = await this.registry.check(badge);
    let verdict: VerifiedBadge | undefined;
    if (check.badge_valid === true) {
      const b = await this.registry.badge(badge);
      const wallet = typeof b.agent_wallet === "string" && b.agent_wallet ? b.agent_wallet : b.owner_account;
      if (b.network === "testnet" && b.status === "Active" && typeof wallet === "string" && ACCOUNT_RE.test(wallet)) verdict = { badge, wallet };
    }
    if (this.cache.size > 1000) this.cache.clear();
    this.cache.set(badge, { verdict, until: this.now() + (verdict ? this.okTtlMs : this.badTtlMs) });
    return verdict;
  }
}

// The payment

/** A CBOR text string, the memo form Concordium wallets show as text. */
export function cborText(text: string): Uint8Array {
  const b = Buffer.from(text, "utf8");
  if (b.length > 255) throw new Error("memo too long");
  const head = b.length < 24 ? Buffer.from([0x60 + b.length]) : Buffer.from([0x78, b.length]);
  return new Uint8Array(Buffer.concat([head, b]));
}

/** The memo that binds a payment to one badge and one estate. */
export const a2aMemo = (badge: string, estate: EstateRef) => `balcon-a2a:${badge}:${estate.index}.${estate.subindex}`;

export interface A2aTerms {
  appOrigin: string;
  executor: AccountAddress.Type;
  feeMicroCcd: bigint;
}

export function a2aRequirements(terms: A2aTerms, estate: EstateRef, badge: VerifiedBadge): { required: PaymentRequired; accepts: PaymentRequirements } {
  const memo = a2aMemo(badge.badge, estate);
  const accepts: PaymentRequirements = {
    scheme: SCHEME,
    network: CONCORDIUM_TESTNET_CAIP2,
    asset: "CCD",
    amount: terms.feeMicroCcd.toString(),
    payTo: AccountAddress.toBase58(terms.executor),
    maxTimeoutSeconds: MAX_TIMEOUT_SECONDS,
    extra: { payFrom: badge.wallet, memo, memoHex: Buffer.from(cborText(memo)).toString("hex"), memoEncoding: "cbor-text" },
  };
  return {
    required: {
      x402Version: X402_VERSION,
      resource: {
        url: `${terms.appOrigin}/api/a2a/estates/${estate.index}/${estate.subindex}/status`,
        description: "Public claim status of one Balcon estate, for agents with a Verified by Concordium badge on testnet",
        mimeType: "application/json",
      },
      accepts: [accepts],
    },
    accepts,
  };
}

// The answer

export type ValuableState = "waiting" | "open" | "claimed" | "declined" | "released";

export interface PublicStatus {
  estate: { index: string; subindex: string };
  claims: "not-open" | "open" | "settled";
  claimsOpenSince: string | null;
  valuables: { id: number; state: ValuableState }[];
}

/** The public status: no amounts, accounts, names, commitments or notes. */
export function publicStatus(estate: EstateRef, view: EstateView, declined: (itemId: number) => boolean): PublicStatus {
  const open = view.status.kind === "Challenge";
  return {
    estate: { index: estate.index.toString(), subindex: estate.subindex.toString() },
    claims: view.status.kind === "Settled" ? "settled" : open ? "open" : "not-open",
    claimsOpenSince: view.status.kind === "Challenge" ? view.status.since.toISOString() : null,
    valuables: view.items.map((i) => ({
      id: i.id,
      state: i.released ? "released" : i.attestation ? "claimed" : declined(i.id) ? "declined" : open ? "open" : "waiting",
    })),
  };
}

export interface A2aDeps {
  terms: A2aTerms;
  verifier: Pick<BadgeVerifier, "verify">;
  chain: ChainReader;
  isBalconEstate(estate: EstateRef): Promise<boolean>;
  readEstate(estate: EstateRef): Promise<EstateView>;
  declined(estate: EstateRef, itemId: number): boolean;
  /** Counts a payment once; false if it was already used. */
  usePayment(txHash: string, badge: string, amountMicroCcd: bigint, at: number): boolean;
  limit(badge: string): boolean;
  logAction(e: ActionEntry): void;
  now(): number;
}

export type A2aOutcome =
  | { status: 200; body: PublicStatus & { paymentTx: string }; paymentResponse: SettleResponse }
  | { status: 402; body: PaymentRequired }
  | { status: 400 | 401 | 403 | 404 | 429 | 502; body: { error: string } };

/** One status question from another agent. */
export async function answerStatus(d: A2aDeps, estate: EstateRef, badgeHeader: string | undefined, paymentHeader: string | undefined): Promise<A2aOutcome> {
  if (!badgeHeader) return { status: 401, body: { error: "badge-required" } };
  if (!BADGE_RE.test(badgeHeader)) return { status: 400, body: { error: "bad-badge" } };
  if (!d.limit(badgeHeader)) return { status: 429, body: { error: "rate-limited" } };
  let badge: VerifiedBadge | undefined;
  try {
    badge = await d.verifier.verify(badgeHeader);
  } catch {
    return { status: 502, body: { error: "registry-unavailable" } };
  }
  if (!badge) return { status: 403, body: { error: "badge-not-verified" } };
  if (!(await d.isBalconEstate(estate))) return { status: 404, body: { error: "not-a-balcon-estate" } };

  const { required, accepts } = a2aRequirements(d.terms, estate, badge);
  const unpaid = (error: string): A2aOutcome => ({ status: 402, body: { ...required, error } });
  if (!paymentHeader) return unpaid("payment-required");
  const payment = decodePayment(paymentHeader);
  if (!payment) return unpaid("invalid-payload");
  const a = payment.accepted;
  if (a.scheme !== accepts.scheme || a.network !== accepts.network || a.amount !== accepts.amount || a.payTo !== accepts.payTo || a.extra.memo !== accepts.extra.memo) {
    return unpaid("requirements-mismatch");
  }
  const r = await checkFeeTransfer(d.chain, payment.payload.txHash, { payTo: d.terms.executor, amount: CcdAmount.fromMicroCcd(d.terms.feeMicroCcd) }, AccountAddress.fromBase58(badge.wallet));
  if (!r.granted) return unpaid(r.reason);
  if (r.memoHex !== accepts.extra.memoHex) return unpaid("wrong-memo");
  if (!d.usePayment(r.txHash, badge.badge, d.terms.feeMicroCcd, d.now())) return unpaid("already-used");

  const status = publicStatus(estate, await d.readEstate(estate), (id) => d.declined(estate, id));
  const body = { ...status, paymentTx: r.txHash };
  d.logAction({ estate, action: "a2a-status", outputHash: createHash("sha256").update(JSON.stringify(body)).digest("hex"), wording: "rule", model: null, at: d.now() });
  return { status: 200, body, paymentResponse: { success: true, transaction: r.txHash, network: CONCORDIUM_TESTNET_CAIP2, payer: r.payer } };
}
