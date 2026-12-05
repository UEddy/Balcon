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
  MemoryFeeLedger,
  checkFeeTransfer,
  grantSetupFee,
  type ChainReader,
  type FeeTerms,
} from "../src/setupFee.js";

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

const settled = { success: true, transaction: HASH, payer: AccountAddress.toBase58(PAYER) };

describe("setup fee is granted only after on-chain finalization", () => {
  it("refuses a payment that is only submitted (received), even if settle reports success", async () => {
    const d = await grantSetupFee({ settle: settled, chain: node(received), terms: TERMS, ledger: new MemoryFeeLedger(), estateRef: "e1" });
    expect(d).toEqual({ granted: false, reason: "not-finalized" });
  });

  it("refuses a payment that is committed but not finalized", async () => {
    const d = await grantSetupFee({ settle: settled, chain: node(committed(transfer())), terms: TERMS, ledger: new MemoryFeeLedger(), estateRef: "e1" });
    expect(d).toEqual({ granted: false, reason: "not-finalized" });
  });

  it("grants once the same payment is finalized, and records nothing before that", async () => {
    const chain = node(committed(transfer()), finalized(transfer()));
    const ledger = new MemoryFeeLedger();
    const first = await grantSetupFee({ settle: settled, chain, terms: TERMS, ledger, estateRef: "e1" });
    expect(first.granted).toBe(false);
    const second = await grantSetupFee({ settle: settled, chain, terms: TERMS, ledger, estateRef: "e1" });
    expect(second).toEqual({ granted: true, txHash: HASH, payer: AccountAddress.toBase58(PAYER) });
  });

  it("refuses when the facilitator reports a failed settlement, without trusting the chain lookup", async () => {
    const chain = node(finalized(transfer()));
    const d = await grantSetupFee({ settle: { ...settled, success: false }, chain, terms: TERMS, ledger: new MemoryFeeLedger(), estateRef: "e1" });
    expect(d).toEqual({ granted: false, reason: "settle-failed" });
    expect(chain.calls).toBe(0);
  });

  it("refuses when settle claims success but the node cannot find the transaction", async () => {
    const d = await grantSetupFee({ settle: settled, chain: node(new Error("NOT_FOUND")), terms: TERMS, ledger: new MemoryFeeLedger(), estateRef: "e1" });
    expect(d).toEqual({ granted: false, reason: "lookup-failed" });
  });

  it("refuses a finalized but rejected transaction", async () => {
    const failed = { ...transfer(), transactionType: TransactionKindString.Failed, failedTransactionType: "transfer", rejectReason: { tag: "InvalidAccountReference" } } as unknown as BlockItemSummary;
    const d = await grantSetupFee({ settle: settled, chain: node(finalized(failed)), terms: TERMS, ledger: new MemoryFeeLedger(), estateRef: "e1" });
    expect(d).toEqual({ granted: false, reason: "rejected" });
  });

  it("refuses an outcome the SDK does not recognise", async () => {
    const d = await checkFeeTransfer(node(finalized(null)), HASH, TERMS);
    expect(d).toEqual({ granted: false, reason: "unknown-outcome" });
  });

  it("refuses a transfer to the wrong account", async () => {
    const d = await checkFeeTransfer(node(finalized(transfer({ to: STRANGER }))), HASH, TERMS);
    expect(d).toEqual({ granted: false, reason: "wrong-recipient" });
  });

  it("refuses an amount below or above the exact fee", async () => {
    for (const micro of [4_999_999n, 5_000_001n]) {
      const d = await checkFeeTransfer(node(finalized(transfer({ amount: CcdAmount.fromMicroCcd(micro) }))), HASH, TERMS);
      expect(d).toEqual({ granted: false, reason: "wrong-amount" });
    }
  });

  it("refuses when the on-chain sender is not the payer the facilitator reported", async () => {
    const d = await grantSetupFee({ settle: settled, chain: node(finalized(transfer({ sender: STRANGER }))), terms: TERMS, ledger: new MemoryFeeLedger(), estateRef: "e1" });
    expect(d).toEqual({ granted: false, reason: "wrong-payer" });
  });

  it("refuses a transaction that is not a transfer", async () => {
    const other = { ...transfer(), transactionType: TransactionKindString.RegisterData } as unknown as BlockItemSummary;
    const d = await checkFeeTransfer(node(finalized(other)), HASH, TERMS);
    expect(d).toEqual({ granted: false, reason: "not-a-transfer" });
  });

  it("refuses a malformed hash without calling the node", async () => {
    const chain = node(finalized(transfer()));
    const d = await checkFeeTransfer(chain, "not-hex", TERMS);
    expect(d).toEqual({ granted: false, reason: "bad-hash" });
    expect(chain.calls).toBe(0);
  });

  it("lets one payment buy one setup only", async () => {
    const ledger = new MemoryFeeLedger();
    const chain = node(finalized(transfer()));
    expect((await grantSetupFee({ settle: settled, chain, terms: TERMS, ledger, estateRef: "e1" })).granted).toBe(true);
    const again = await grantSetupFee({ settle: { ...settled, transaction: HASH.toUpperCase() }, chain, terms: TERMS, ledger, estateRef: "e2" });
    expect(again).toEqual({ granted: false, reason: "already-used" });
  });
});
