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
import { MemoryYearLedger } from "../src/yearFee.js";
import { CONCORDIUM_TESTNET_CAIP2, decodePayment, encodeHeader, handleYearFee, requirementsFor, yearStatus, type YearFeeDeps } from "../src/x402.js";

const addr = (n: number) => AccountAddress.fromBuffer(new Uint8Array(32).fill(n).buffer);
const EXECUTOR = addr(1);
const OWNER = addr(2);
const STRANGER = addr(3);
const HASH = "ab".repeat(32);
const NOW = Date.UTC(2026, 11, 6);
const DAY = 24 * 3_600_000;
const FEE = 1_500_000_000n;
const TERMS = { appOrigin: "https://trybalcon.vercel.app", executor: EXECUTOR, feeMicroCcd: FEE };
const OWNER58 = AccountAddress.toBase58(OWNER);
const MEMO = "78" + "61".repeat(4);

const transferFrom = (sender: AccountAddress.Type, amount = FEE, memo?: string): BlockItemSummary =>
  ({
    index: 0n,
    energyCost: Energy.create(501n),
    hash: TransactionHash.fromHexString(HASH),
    type: TransactionSummaryType.AccountTransaction,
    cost: 1000n,
    sender,
    transactionType: memo ? TransactionKindString.TransferWithMemo : TransactionKindString.Transfer,
    transfer: { tag: TransactionEventTag.Transferred, amount: CcdAmount.fromMicroCcd(amount), to: EXECUTOR },
    ...(memo ? { memo: { tag: TransactionEventTag.TransferMemo, memo } } : {}),
  }) as BlockItemSummary;
const finalized = (s: BlockItemSummary): BlockItemStatus =>
  ({ status: TransactionStatusEnum.Finalized, outcome: { blockHash: BlockHash.fromHexString("cd".repeat(32)), summary: s } }) as BlockItemStatus;
const received = { status: TransactionStatusEnum.Received } as BlockItemStatus;

function deps(...statuses: BlockItemStatus[]): YearFeeDeps & { ledger: MemoryYearLedger } {
  let i = 0;
  return {
    chain: { getBlockItemStatus: async () => statuses[Math.min(i++, statuses.length - 1)]! },
    ledger: new MemoryYearLedger(),
    terms: TERMS,
    now: () => NOW,
  };
}

const { accepts } = requirementsFor(OWNER58, TERMS);
const payment = (over: Record<string, unknown> = {}) => encodeHeader({ x402Version: 2, accepted: accepts, payload: { txHash: HASH }, ...over });

describe("x402 yearly fee", () => {
  it("asks for exactly the yearly fee in CCD on testnet, payable to the executor", async () => {
    const r = await handleYearFee(deps(received), OWNER, undefined);
    expect(r).toEqual({
      status: 402,
      body: {
        x402Version: 2,
        error: "payment-required",
        resource: {
          url: `https://trybalcon.vercel.app/api/owners/${OWNER58}/year`,
          description: "Balcon yearly fee: one year of sponsored edits and executor service for this owner account",
          mimeType: "application/json",
        },
        accepts: [{ scheme: "exact-txhash", network: CONCORDIUM_TESTNET_CAIP2, asset: "CCD", amount: "1500000000", payTo: AccountAddress.toBase58(EXECUTOR), maxTimeoutSeconds: 600, extra: {} }],
      },
    });
  });

  it("grants a year only once the owner's transfer is finalized, and a retry changes nothing", async () => {
    const d = deps(received, finalized(transferFrom(OWNER)));
    expect(await handleYearFee(d, OWNER, payment())).toMatchObject({ status: 402, body: { error: "not-finalized" } });
    expect(d.ledger.paidUntil(OWNER58)).toBeUndefined();
    const ok = {
      status: 200,
      body: { paidUntil: new Date(Date.UTC(2027, 11, 6)).toISOString(), txHash: HASH },
      memoHex: undefined,
      paymentResponse: { success: true, transaction: HASH, network: CONCORDIUM_TESTNET_CAIP2, payer: OWNER58 },
    };
    expect(await handleYearFee(d, OWNER, payment())).toEqual(ok);
    expect(await handleYearFee(d, OWNER, payment())).toEqual(ok);
    expect(d.ledger.paidUntil(OWNER58)).toBe(Date.UTC(2027, 11, 6));
  });

  it("hands back the transfer's memo for passkey linking", async () => {
    const r = await handleYearFee(deps(finalized(transferFrom(OWNER, FEE, MEMO))), OWNER, payment());
    expect(r).toMatchObject({ status: 200, memoHex: MEMO });
  });

  it("refuses a transfer sent by another account, or for another amount", async () => {
    expect(await handleYearFee(deps(finalized(transferFrom(STRANGER))), OWNER, payment())).toMatchObject({ status: 402, body: { error: "wrong-payer" } });
    expect(await handleYearFee(deps(finalized(transferFrom(OWNER, FEE - 1n))), OWNER, payment())).toMatchObject({ status: 402, body: { error: "wrong-amount" } });
  });

  it("refuses payloads that change the terms or carry anything unexpected", async () => {
    const d = deps(finalized(transferFrom(OWNER)));
    expect(await handleYearFee(d, OWNER, payment({ accepted: { ...accepts, amount: "1" } }))).toMatchObject({ status: 402, body: { error: "requirements-mismatch" } });
    expect(await handleYearFee(d, OWNER, payment({ accepted: { ...accepts, payTo: AccountAddress.toBase58(STRANGER) } }))).toMatchObject({ body: { error: "requirements-mismatch" } });
    expect(await handleYearFee(d, OWNER, payment({ accepted: { ...accepts, scheme: "exact" } }))).toMatchObject({ body: { error: "invalid-payload" } });
    expect(await handleYearFee(d, OWNER, payment({ x402Version: 1 }))).toMatchObject({ body: { error: "invalid-payload" } });
    expect(await handleYearFee(d, OWNER, payment({ payload: { txHash: HASH, payer: "x" } }))).toMatchObject({ body: { error: "invalid-payload" } });
    expect(await handleYearFee(d, OWNER, "not base64!")).toMatchObject({ body: { error: "invalid-payload" } });
    expect(decodePayment(payment())).toBeDefined();
  });

  it("reports paid-until, whether the year runs, and opens renewal 30 days before expiry", () => {
    const l = new MemoryYearLedger();
    expect(yearStatus(l, OWNER, NOW, FEE)).toEqual({ paidUntil: null, active: false, renewOpen: true, feeMicroCcd: "1500000000" });
    l.set(OWNER58, NOW + 31 * DAY);
    expect(yearStatus(l, OWNER, NOW, FEE)).toMatchObject({ active: true, renewOpen: false });
    l.set(OWNER58, NOW + 30 * DAY);
    expect(yearStatus(l, OWNER, NOW, FEE)).toMatchObject({ active: true, renewOpen: true });
    l.set(OWNER58, NOW);
    expect(yearStatus(l, OWNER, NOW, FEE)).toEqual({ paidUntil: new Date(NOW).toISOString(), active: false, renewOpen: true, feeMicroCcd: "1500000000" });
  });
});
