/**
 * x402 on Concordium: the owner's yearly fee.
 *
 * Follows Concordium's x402 integration flow. The server answers an unpaid
 * request with 402 and the payment requirements. The client submits the CCD
 * transfer itself from the owner's wallet, gets the transaction hash, and
 * retries with a base64 Payment Payload carrying that hash. The server checks
 * the transaction on-chain (finalized, succeeded, exact amount, right
 * recipient, sent by the paying owner account, used once) and only then adds
 * a year. Shapes are @x402/core's PaymentRequired, PaymentPayload and
 * SettleResponse (x402Version 2).
 */
import { AccountAddress, CcdAmount } from "@concordium/web-sdk";
import type { PaymentPayload, PaymentRequired, PaymentRequirements, SettleResponse } from "@x402/core/types";
import { z } from "zod";
import { RENEW_WINDOW_MS, grantYear, type ChainReader, type FeeRefusal, type YearLedger } from "./yearFee.js";

/** CAIP-2 id of Concordium testnet, as @x402/concordium defines it. */
export const CONCORDIUM_TESTNET_CAIP2 = "ccd:4221332d34e1694168c2a0c0b3fd0f27";
export const X402_VERSION = 2;
/** How long the client has to pay and retry. */
export const MAX_TIMEOUT_SECONDS = 600;
/**
 * Our scheme name. The payload carries the hash of a transfer the client
 * already submitted, unlike @x402/concordium's "exact" scheme, whose payload
 * is a signed transaction for the facilitator to submit.
 */
export const SCHEME = "exact-txhash";

/** Request headers that may carry the payment: x402 v2's name, and the name in Concordium's guide. */
export const PAYMENT_HEADERS = ["payment-signature", "x-payment"] as const;

export interface YearFeeTerms {
  appOrigin: string;
  executor: AccountAddress.Type;
  feeMicroCcd: bigint;
}

export function requirementsFor(account: string, terms: YearFeeTerms): { required: PaymentRequired; accepts: PaymentRequirements } {
  const accepts: PaymentRequirements = {
    scheme: SCHEME,
    network: CONCORDIUM_TESTNET_CAIP2,
    asset: "CCD",
    amount: terms.feeMicroCcd.toString(),
    payTo: AccountAddress.toBase58(terms.executor),
    maxTimeoutSeconds: MAX_TIMEOUT_SECONDS,
    extra: {},
  };
  const required: PaymentRequired = {
    x402Version: X402_VERSION,
    resource: {
      url: `${terms.appOrigin}/api/owners/${account}/year`,
      description: "Balcon yearly fee: one year of sponsored edits and executor service for this owner account",
      mimeType: "application/json",
    },
    accepts: [accepts],
  };
  return { required, accepts };
}

const Requirement = z
  .object({
    scheme: z.literal(SCHEME),
    network: z.string(),
    asset: z.string(),
    amount: z.string(),
    payTo: z.string(),
    maxTimeoutSeconds: z.number(),
    extra: z.record(z.string(), z.unknown()),
  })
  .strict();

/** The Payment Payload this route accepts. */
export const YearPaymentPayload = z
  .object({
    x402Version: z.literal(X402_VERSION),
    resource: z.object({ url: z.string() }).passthrough().optional(),
    accepted: Requirement,
    payload: z.object({ txHash: z.string().regex(/^[0-9a-fA-F]{64}$/) }).strict(),
    extensions: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

export const encodeHeader = (v: unknown) => Buffer.from(JSON.stringify(v), "utf8").toString("base64");

/** Decodes a base64 Payment Payload header; undefined if it is not one this route accepts. */
export function decodePayment(header: string): z.infer<typeof YearPaymentPayload> | undefined {
  if (header.length > 8192 || !/^[A-Za-z0-9+/]+={0,2}$/.test(header)) return undefined;
  try {
    const r = YearPaymentPayload.safeParse(JSON.parse(Buffer.from(header, "base64").toString("utf8")));
    return r.success ? r.data : undefined;
  } catch {
    return undefined;
  }
}

const sameRequirement = (a: PaymentRequirements, b: z.infer<typeof Requirement>) =>
  a.scheme === b.scheme && a.network === b.network && a.asset === b.asset && a.amount === b.amount && a.payTo === b.payTo && a.maxTimeoutSeconds === b.maxTimeoutSeconds && Object.keys(b.extra).length === 0;

export type YearOutcome =
  | { status: 200; body: { paidUntil: string; txHash: string }; memoHex: string | undefined; paymentResponse: SettleResponse }
  | { status: 402; body: PaymentRequired };

export interface YearFeeDeps {
  chain: ChainReader;
  ledger: YearLedger;
  terms: YearFeeTerms;
  now(): number;
}

/**
 * Buys one year for `account` with a transfer that account sent. Without a
 * payment, or with one that does not check out, answers 402 with the terms.
 * Showing the same payment again changes nothing and answers 200, so a client
 * can retry safely.
 */
export async function handleYearFee(deps: YearFeeDeps, account: AccountAddress.Type, paymentHeader: string | undefined): Promise<YearOutcome> {
  const key = AccountAddress.toBase58(account);
  const { required, accepts } = requirementsFor(key, deps.terms);
  const unpaid = (error: string): YearOutcome => ({ status: 402, body: { ...required, error } });
  if (!paymentHeader) return unpaid("payment-required");
  const payment = decodePayment(paymentHeader);
  if (!payment) return unpaid("invalid-payload");
  if (!sameRequirement(accepts, payment.accepted)) return unpaid("requirements-mismatch");

  const r = await grantYear({
    chain: deps.chain,
    txHash: payment.payload.txHash,
    payer: account,
    terms: { payTo: deps.terms.executor, amount: CcdAmount.fromMicroCcd(deps.terms.feeMicroCcd) },
    ledger: deps.ledger,
    now: deps.now(),
  });
  if (!r.granted) return unpaid(r.reason satisfies FeeRefusal);
  return {
    status: 200,
    body: { paidUntil: new Date(r.paidUntil).toISOString(), txHash: r.txHash },
    memoHex: r.memoHex,
    paymentResponse: { success: true, transaction: r.txHash, network: CONCORDIUM_TESTNET_CAIP2, payer: r.payer },
  };
}

/** What the dashboard shows: paid-until, whether editing runs, and whether renewal is offered yet. */
export function yearStatus(ledger: YearLedger, account: AccountAddress.Type, now: number, feeMicroCcd: bigint) {
  const until = ledger.paidUntil(AccountAddress.toBase58(account));
  return {
    paidUntil: until === undefined ? null : new Date(until).toISOString(),
    active: until !== undefined && until > now,
    renewOpen: until === undefined || until - now <= RENEW_WINDOW_MS,
    feeMicroCcd: feeMicroCcd.toString(),
  };
}
