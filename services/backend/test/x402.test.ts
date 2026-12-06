import { describe, expect, it } from "vitest";
import {
  AccountAddress,
  BlockHash,
  CcdAmount,
  Energy,
  TransactionEventTag,
  TransactionHash,
  TransactionKindString,
  TransactionStatusEnum,
  TransactionSummaryType,
  type BlockItemStatus,
  type BlockItemSummary,
} from "@concordium/web-sdk";
import { MemoryFeeLedger } from "../src/setupFee.js";
import { CONCORDIUM_TESTNET_CAIP2, decodePayment, encodeHeader, handleSetupFee, requirementsFor, type SetupFeeDeps } from "../src/x402.js";

const addr = (n: number) => AccountAddress.fromBuffer(new Uint8Array(32).fill(n).buffer);
const EXECUTOR = addr(1);
const OWNER = addr(2);
const STRANGER = addr(3);
const HASH = "ab".repeat(32);
const ESTATE = { index: 7001n, subindex: 0n };
const TERMS = { appOrigin: "https://trybalcon.vercel.app", executor: EXECUTOR, feeMicroCcd: 5_000_000n };

const transferFrom = (sender: AccountAddress.Type, amount = 5_000_000n): BlockItemSummary =>
  ({
    index: 0n,
    energyCost: Energy.create(501n),
    hash: TransactionHash.fromHexString(HASH),
    type: TransactionSummaryType.AccountTransaction,
    cost: 1000n,
    sender,
    transactionType: TransactionKindString.Transfer,
    transfer: { tag: TransactionEventTag.Transferred, amount: CcdAmount.fromMicroCcd(amount), to: EXECUTOR },
  }) as BlockItemSummary;
const finalized = (s: BlockItemSummary): BlockItemStatus =>
  ({ status: TransactionStatusEnum.Finalized, outcome: { blockHash: BlockHash.fromHexString("cd".repeat(32)), summary: s } }) as BlockItemStatus;
const received = { status: TransactionStatusEnum.Received } as BlockItemStatus;

function deps(...statuses: BlockItemStatus[]): SetupFeeDeps & { ledger: MemoryFeeLedger } {
  let i = 0;
  return {
    chain: { getBlockItemStatus: async () => statuses[Math.min(i++, statuses.length - 1)]! },
    ledger: new MemoryFeeLedger(),
    estateParties: async (e) => (e.index === 7001n || e.index === 7002n ? { owner: OWNER, executor: EXECUTOR } : e.index === 9n ? { owner: OWNER, executor: STRANGER } : undefined),
    terms: TERMS,
  };
}

const { accepts } = requirementsFor(ESTATE, TERMS);
const payment = (over: Record<string, unknown> = {}) => encodeHeader({ x402Version: 2, accepted: accepts, payload: { txHash: HASH }, ...over });

describe("x402 setup fee", () => {
  it("asks for exactly the setup fee in CCD on testnet, payable to the executor", async () => {
    const r = await handleSetupFee(deps(received), ESTATE, undefined);
    expect(r).toEqual({
      status: 402,
      body: {
        x402Version: 2,
        error: "payment-required",
        resource: {
          url: "https://trybalcon.vercel.app/api/estates/7001/0/setup",
          description: "Balcon executor setup fee: pays the attestClaim, release and anchor fees for this estate",
          mimeType: "application/json",
        },
        accepts: [{ scheme: "exact-txhash", network: CONCORDIUM_TESTNET_CAIP2, asset: "CCD", amount: "5000000", payTo: AccountAddress.toBase58(EXECUTOR), maxTimeoutSeconds: 600, extra: {} }],
      },
    });
  });

  it("grants only once the owner's transfer is finalized, then remembers it", async () => {
    const d = deps(received, finalized(transferFrom(OWNER)));
    expect(await handleSetupFee(d, ESTATE, payment())).toMatchObject({ status: 402, body: { error: "not-finalized" } });
    expect(await handleSetupFee(d, ESTATE, payment())).toEqual({
      status: 200,
      body: { setup: "paid", txHash: HASH },
      paymentResponse: { success: true, transaction: HASH, network: CONCORDIUM_TESTNET_CAIP2, payer: AccountAddress.toBase58(OWNER) },
    });
    expect(await handleSetupFee(d, ESTATE, undefined)).toEqual({ status: 200, body: { setup: "paid", txHash: HASH } });
  });

  it("refuses the same payment for a second estate", async () => {
    const d = deps(finalized(transferFrom(OWNER)));
    expect((await handleSetupFee(d, ESTATE, payment())).status).toBe(200);
    const other = { index: 7002n, subindex: 0n };
    const r = await handleSetupFee(d, other, encodeHeader({ x402Version: 2, accepted: requirementsFor(other, TERMS).accepts, payload: { txHash: HASH } }));
    expect(r).toMatchObject({ status: 402, body: { error: "already-used" } });
  });

  it("refuses a transfer sent by someone other than the estate owner, or for less", async () => {
    expect(await handleSetupFee(deps(finalized(transferFrom(STRANGER))), ESTATE, payment())).toMatchObject({ status: 402, body: { error: "wrong-payer" } });
    expect(await handleSetupFee(deps(finalized(transferFrom(OWNER, 4_999_999n))), ESTATE, payment())).toMatchObject({ status: 402, body: { error: "wrong-amount" } });
  });

  it("refuses payloads that change the terms or carry anything unexpected", async () => {
    const d = deps(finalized(transferFrom(OWNER)));
    expect(await handleSetupFee(d, ESTATE, payment({ accepted: { ...accepts, amount: "1" } }))).toMatchObject({ status: 402, body: { error: "requirements-mismatch" } });
    expect(await handleSetupFee(d, ESTATE, payment({ accepted: { ...accepts, payTo: AccountAddress.toBase58(STRANGER) } }))).toMatchObject({ body: { error: "requirements-mismatch" } });
    expect(await handleSetupFee(d, ESTATE, payment({ accepted: { ...accepts, scheme: "exact" } }))).toMatchObject({ body: { error: "invalid-payload" } });
    expect(await handleSetupFee(d, ESTATE, payment({ x402Version: 1 }))).toMatchObject({ body: { error: "invalid-payload" } });
    expect(await handleSetupFee(d, ESTATE, payment({ payload: { txHash: HASH, payer: "x" } }))).toMatchObject({ body: { error: "invalid-payload" } });
    expect(await handleSetupFee(d, ESTATE, "not base64!")).toMatchObject({ body: { error: "invalid-payload" } });
    expect(decodePayment(payment())).toBeDefined();
  });

  it("serves only Balcon estates run by this executor", async () => {
    expect(await handleSetupFee(deps(received), { index: 1n, subindex: 0n }, undefined)).toEqual({ status: 404, body: { error: "not-a-balcon-estate" } });
    expect(await handleSetupFee(deps(received), { index: 9n, subindex: 0n }, undefined)).toEqual({ status: 403, body: { error: "other-executor" } });
  });
});
