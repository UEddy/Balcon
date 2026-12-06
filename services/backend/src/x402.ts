/**
 * x402 on Concordium: the executor's setup fee.
 *
 * Follows Concordium's x402 integration flow. The server answers an unpaid
 * request with 402 and the payment requirements. The client submits the CCD
 * transfer itself from the owner's wallet, gets the transaction hash, and
 * retries with a base64 Payment Payload carrying that hash. The server checks
 * the transaction on-chain (finalized, succeeded, exact amount, right
 * recipient, sent by the estate owner, used once) and only then grants the
 * setup. Shapes are @x402/core's PaymentRequired, PaymentPayload and
 * SettleResponse (x402Version 2).
 */
import { AccountAddress, CcdAmount } from "@concordium/web-sdk";
import type { PaymentPayload, PaymentRequired, PaymentRequirements, SettleResponse } from "@x402/core/types";
import { z } from "zod";
import type { EstateRef } from "./claims.js";
import { grantSetupFee, type ChainReader, type FeeLedger, type FeeRefusal } from "./setupFee.js";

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

export interface SetupFeeTerms {
  appOrigin: string;
  executor: AccountAddress.Type;
  feeMicroCcd: bigint;
}

export function requirementsFor(estate: EstateRef, terms: SetupFeeTerms): { required: PaymentRequired; accepts: PaymentRequirements } {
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
      url: `${terms.appOrigin}/api/estates/${estate.index}/${estate.subindex}/setup`,
      description: "Balcon executor setup fee: pays the attestClaim, release and anchor fees for this estate",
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
export const SetupPaymentPayload = z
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
export function decodePayment(header: string): z.infer<typeof SetupPaymentPayload> | undefined {
  if (header.length > 8192 || !/^[A-Za-z0-9+/]+={0,2}$/.test(header)) return undefined;
  try {
    const r = SetupPaymentPayload.safeParse(JSON.parse(Buffer.from(header, "base64").toString("utf8")));
    return r.success ? r.data : undefined;
  } catch {
    return undefined;
  }
}

const sameRequirement = (a: PaymentRequirements, b: z.infer<typeof Requirement>) =>
  a.scheme === b.scheme && a.network === b.network && a.asset === b.asset && a.amount === b.amount && a.payTo === b.payTo && a.maxTimeoutSeconds === b.maxTimeoutSeconds && Object.keys(b.extra).length === 0;

export type SetupOutcome =
  | { status: 200; body: { setup: "paid"; txHash: string }; paymentResponse?: SettleResponse }
  | { status: 402; body: PaymentRequired }
  | { status: 403 | 404; body: { error: string } };

export interface SetupFeeDeps {
  chain: ChainReader;
  ledger: FeeLedger & { paidTx(estateRef: string): string | undefined };
  /** The estate's owner and executor, or undefined if it is not a Balcon estate of our module. */
  estateParties(estate: EstateRef): Promise<{ owner: AccountAddress.Type; executor: AccountAddress.Type } | undefined>;
  terms: SetupFeeTerms;
}

export async function handleSetupFee(deps: SetupFeeDeps, estate: EstateRef, paymentHeader: string | undefined): Promise<SetupOutcome> {
  const parties = await deps.estateParties(estate);
  if (!parties) return { status: 404, body: { error: "not-a-balcon-estate" } };
  if (!AccountAddress.equals(parties.executor, deps.terms.executor)) return { status: 403, body: { error: "other-executor" } };

  const estateRef = `${estate.index},${estate.subindex}`;
  const paid = deps.ledger.paidTx(estateRef);
  if (paid) return { status: 200, body: { setup: "paid", txHash: paid } };

  const { required, accepts } = requirementsFor(estate, deps.terms);
  const unpaid = (error: string): SetupOutcome => ({ status: 402, body: { ...required, error } });
  if (!paymentHeader) return unpaid("payment-required");
  const payment = decodePayment(paymentHeader);
  if (!payment) return unpaid("invalid-payload");
  if (!sameRequirement(accepts, payment.accepted)) return unpaid("requirements-mismatch");

  const decision = await grantSetupFee({
    settle: { success: true, transaction: payment.payload.txHash, payer: AccountAddress.toBase58(parties.owner) },
    chain: deps.chain,
    terms: { payTo: deps.terms.executor, amount: CcdAmount.fromMicroCcd(deps.terms.feeMicroCcd) },
    ledger: deps.ledger,
    estateRef,
  });
  if (!decision.granted) return unpaid(decision.reason satisfies FeeRefusal);
  return {
    status: 200,
    body: { setup: "paid", txHash: decision.txHash },
    paymentResponse: { success: true, transaction: decision.txHash, network: CONCORDIUM_TESTNET_CAIP2, payer: decision.payer },
  };
}
