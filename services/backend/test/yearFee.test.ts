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
import {
  MemoryYearLedger,
  addYear,
  amountDue,
  checkFeeTransfer,
  grantYear,
  yearActive,
  type ChainReader,
  type FeeTerms,
} from "../src/yearFee.js";

const addr = (n: number) => AccountAddress.fromBuffer(new Uint8Array(32).fill(n).buffer);
const EXECUTOR = addr(1);
const PAYER = addr(2);
const STRANGER = addr(3);
const FEE = CcdAmount.fromMicroCcd(5_000_000n);
const TERMS: FeeTerms = { payTo: EXECUTOR, amount: FEE };
const HASH = "ab".repeat(32);
const BLOCK = BlockHash.fromHexString("cd".repeat(32));

function transfer(opts: { to?: AccountAddress.Type; amount?: CcdAmount.Type; sender?: AccountAddress.Type } = {}): BlockItemSummary {
  return {
    index: 0n,
    energyCost: Energy.create(501n),
    hash: TransactionHash.fromHexString(HASH),
    type: TransactionSummaryType.AccountTransaction,
    cost: 1000n,
    sender: opts.sender ?? PAYER,
    sponsor: { sponsor: EXECUTOR, cost: CcdAmount.fromMicroCcd(1000n) },
    transactionType: TransactionKindString.Transfer,
    transfer: {
      tag: TransactionEventTag.Transferred,
      amount: opts.amount ?? FEE,
      to: opts.to ?? EXECUTOR,
    },
  } as BlockItemSummary;
}

const finalized = (summary: BlockItemSummary | null): BlockItemStatus =>
  ({ status: TransactionStatusEnum.Finalized, outcome: { blockHash: BLOCK, summary } }) as BlockItemStatus;
const committed = (summary: BlockItemSummary): BlockItemStatus =>
  ({ status: TransactionStatusEnum.Committed, outcomes: [{ blockHash: BLOCK, summary }] }) as BlockItemStatus;
const received: BlockItemStatus = { status: TransactionStatusEnum.Received } as BlockItemStatus;

/** A fake node whose answer can change between calls, like a real one. */
function node(...answers: (BlockItemStatus | Error)[]): ChainReader & { calls: number } {
  const n = {
    calls: 0,
    async getBlockItemStatus() {
      const a = answers[Math.min(n.calls, answers.length - 1)];
      n.calls += 1;
      if (a instanceof Error) throw a;
      return a as BlockItemStatus;
    },
  };
  return n;
}

const NOW = Date.UTC(2026, 11, 6);
const grant = (chain: ChainReader, ledger = new MemoryYearLedger(), over: { txHash?: string; payer?: AccountAddress.Type; now?: number } = {}) =>
  grantYear({ chain, txHash: over.txHash ?? HASH, payer: over.payer ?? PAYER, payTo: EXECUTOR, fees: FEES, ledger, now: over.now ?? NOW });
/** Setup plus the first year is the 5 CCD the fake transfers carry. */
const FEES = { setupMicroCcd: 4_000_000n, yearMicroCcd: 1_000_000n };
const due = (first: boolean) => amountDue(FEES, first);
const P = AccountAddress.toBase58(PAYER);

describe("a year is granted only after on-chain finalization", () => {
  it("refuses a payment that is only submitted (received)", async () => {
    expect(await grant(node(received))).toEqual({ granted: false, reason: "not-finalized" });
  });

  it("refuses a payment that is committed but not finalized", async () => {
    expect(await grant(node(committed(transfer())))).toEqual({ granted: false, reason: "not-finalized" });
  });

  it("grants once the same payment is finalized, and records nothing before that", async () => {
    const chain = node(committed(transfer()), finalized(transfer()));
    const ledger = new MemoryYearLedger();
    expect((await grant(chain, ledger)).granted).toBe(false);
    expect(ledger.paidUntil(P)).toBeUndefined();
    expect(await grant(chain, ledger)).toEqual({ granted: true, txHash: HASH, payer: P, memoHex: undefined, paidUntil: Date.UTC(2027, 11, 6), fresh: true, amountMicroCcd: 5_000_000n });
  });

  it("refuses when the node cannot find the transaction", async () => {
    expect(await grant(node(new Error("NOT_FOUND")))).toEqual({ granted: false, reason: "lookup-failed" });
  });

  it("refuses a finalized but rejected transaction", async () => {
    const failed = { ...transfer(), transactionType: TransactionKindString.Failed, failedTransactionType: "transfer", rejectReason: { tag: "InvalidAccountReference" } } as unknown as BlockItemSummary;
    expect(await grant(node(finalized(failed)))).toEqual({ granted: false, reason: "rejected" });
  });

  it("refuses an outcome the SDK does not recognise", async () => {
    expect(await checkFeeTransfer(node(finalized(null)), HASH, TERMS)).toEqual({ granted: false, reason: "unknown-outcome" });
  });

  it("refuses a transfer to the wrong account", async () => {
    expect(await checkFeeTransfer(node(finalized(transfer({ to: STRANGER }))), HASH, TERMS)).toEqual({ granted: false, reason: "wrong-recipient" });
  });

  it("refuses an amount below or above the exact fee", async () => {
    for (const micro of [4_999_999n, 5_000_001n]) {
      const d = await checkFeeTransfer(node(finalized(transfer({ amount: CcdAmount.fromMicroCcd(micro) }))), HASH, TERMS);
      expect(d).toEqual({ granted: false, reason: "wrong-amount" });
    }
  });

  it("refuses a transfer the paying account did not send", async () => {
    expect(await grant(node(finalized(transfer({ sender: STRANGER }))))).toEqual({ granted: false, reason: "wrong-payer" });
  });

  it("refuses a transaction that is not a transfer", async () => {
    const other = { ...transfer(), transactionType: TransactionKindString.RegisterData } as unknown as BlockItemSummary;
    expect(await checkFeeTransfer(node(finalized(other)), HASH, TERMS)).toEqual({ granted: false, reason: "not-a-transfer" });
  });

  it("refuses a malformed hash without calling the node", async () => {
    const chain = node(finalized(transfer()));
    expect(await checkFeeTransfer(chain, "not-hex", TERMS)).toEqual({ granted: false, reason: "bad-hash" });
    expect(chain.calls).toBe(0);
  });

  it("returns a transfer-with-memo's memo bytes", async () => {
    const withMemo = { ...transfer(), transactionType: TransactionKindString.TransferWithMemo, memo: { tag: TransactionEventTag.TransferMemo, memo: "78AB" } } as unknown as BlockItemSummary;
    expect(await checkFeeTransfer(node(finalized(withMemo)), HASH, TERMS)).toMatchObject({ granted: true, memoHex: "78ab" });
  });

  it("counts one payment once: a retry adds nothing, and another account cannot use it", async () => {
    const ledger = new MemoryYearLedger();
    const chain = node(finalized(transfer()));
    expect(await grant(chain, ledger)).toMatchObject({ granted: true, paidUntil: Date.UTC(2027, 11, 6), fresh: true });
    expect(await grant(chain, ledger, { txHash: HASH.toUpperCase(), now: NOW + 1 })).toMatchObject({ granted: true, paidUntil: Date.UTC(2027, 11, 6), fresh: false });
    expect(ledger.claimYear(HASH, AccountAddress.toBase58(STRANGER), 5_000_000n, due, NOW)).toEqual({ refused: "already-used" });
  });

  it("charges the setup fee with the first year only: a renewal must be the yearly fee", async () => {
    const ledger = new MemoryYearLedger();
    expect(await grant(node(finalized(transfer())), ledger)).toMatchObject({ granted: true, amountMicroCcd: 5_000_000n });
    // A second payment of setup plus a year is refused; one year is accepted.
    const again = await grant(node(finalized(transfer())), ledger, { txHash: "cd".repeat(32) });
    expect(again).toEqual({ granted: false, reason: "wrong-amount" });
    const renew = await grant(node(finalized(transfer({ amount: CcdAmount.fromMicroCcd(1_000_000n) }))), ledger, { txHash: "cd".repeat(32) });
    expect(renew).toMatchObject({ granted: true, amountMicroCcd: 1_000_000n, paidUntil: Date.UTC(2028, 11, 6) });
    // A first payment of only the yearly fee is refused.
    expect(await grant(node(finalized(transfer({ amount: CcdAmount.fromMicroCcd(1_000_000n) }))), new MemoryYearLedger())).toEqual({ granted: false, reason: "wrong-amount" });
  });
});

describe("year arithmetic", () => {
  it("adds a calendar year, renewing from the later of now or paid-until", () => {
    expect(addYear(Date.UTC(2026, 11, 6, 13))).toBe(Date.UTC(2027, 11, 6, 13));
    const l = new MemoryYearLedger();
    l.set(P, Date.UTC(2027, 0, 1));
    expect((l.claimYear("01".repeat(32), P, 1_000_000n, due, Date.UTC(2026, 11, 6)) as { paidUntil: number }).paidUntil).toBe(Date.UTC(2028, 0, 1));
    expect((l.claimYear("02".repeat(32), P, 1_000_000n, due, Date.UTC(2029, 5, 1)) as { paidUntil: number }).paidUntil).toBe(Date.UTC(2030, 5, 1));
  });

  it("treats a year as running only before paid-until", () => {
    const l = new MemoryYearLedger();
    expect(yearActive(l, P, NOW)).toBe(false);
    l.set(P, NOW + 1);
    expect(yearActive(l, P, NOW)).toBe(true);
    expect(yearActive(l, P, NOW + 1)).toBe(false);
  });
});
