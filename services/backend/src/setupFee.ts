/**
 * Setup fee gate.
 *
 * The x402 facilitator submits the payer's sponsored transfer and waits for
 * finalization, but the backend never trusts that report alone. A setup fee is
 * granted only when the node itself says the transfer is finalized, succeeded,
 * went to the executor account, moved exactly the required amount, and has not
 * paid for another estate before.
 */
import {
  AccountAddress,
  CcdAmount,
  TransactionHash,
  TransactionKindString,
  TransactionStatusEnum,
  TransactionSummaryType,
  isKnown,
  type BlockItemStatus,
} from "@concordium/web-sdk";

/** The only chain call the gate needs, so tests can supply a fake node. */
export interface ChainReader {
  getBlockItemStatus(hash: TransactionHash.Type): Promise<BlockItemStatus>;
}

export interface FeeTerms {
  /** Executor account that must receive the fee. */
  payTo: AccountAddress.Type;
  /** Exact fee in microCCD. */
  amount: CcdAmount.Type;
}

/** Records which payments have already bought a setup. */
export interface FeeLedger {
  /** Returns true the first time a transaction hash is claimed, false after. */
  claim(txHash: string, estateRef: string): boolean;
}

export type FeeRefusal =
  | "settle-failed"
  | "bad-hash"
  | "lookup-failed"
  | "not-finalized"
  | "unknown-outcome"
  | "not-account-transaction"
  | "rejected"
  | "not-a-transfer"
  | "wrong-recipient"
  | "wrong-amount"
  | "wrong-payer"
  | "already-used";

export type FeeDecision =
  | { granted: true; txHash: string; payer: string }
  | { granted: false; reason: FeeRefusal };

const refuse = (reason: FeeRefusal): FeeDecision => ({ granted: false, reason });

/**
 * Checks one transaction on-chain against the fee terms. Pure read: it grants
 * nothing and records nothing.
 */
export async function checkFeeTransfer(
  chain: ChainReader,
  txHashHex: string,
  terms: FeeTerms,
  expectedPayer?: AccountAddress.Type,
): Promise<FeeDecision> {
  let hash: TransactionHash.Type;
  try {
    hash = TransactionHash.fromHexString(txHashHex);
  } catch {
    return refuse("bad-hash");
  }

  let status: BlockItemStatus;
  try {
    status = await chain.getBlockItemStatus(hash);
  } catch {
    return refuse("lookup-failed");
  }

  // Received or committed is not enough: a committed block can still be
  // dropped. Only a finalized outcome counts.
  if (status.status !== TransactionStatusEnum.Finalized) {
    return refuse("not-finalized");
  }

  const summary = status.outcome.summary;
  if (!isKnown(summary)) return refuse("unknown-outcome");
  if (summary.type !== TransactionSummaryType.AccountTransaction) {
    return refuse("not-account-transaction");
  }
  if (summary.transactionType === TransactionKindString.Failed) {
    return refuse("rejected");
  }
  if (
    summary.transactionType !== TransactionKindString.Transfer &&
    summary.transactionType !== TransactionKindString.TransferWithMemo
  ) {
    return refuse("not-a-transfer");
  }

  const { to, amount } = summary.transfer;
  if (!AccountAddress.equals(to, terms.payTo)) return refuse("wrong-recipient");
  if (amount.microCcdAmount !== terms.amount.microCcdAmount) {
    return refuse("wrong-amount");
  }
  if (expectedPayer && !AccountAddress.equals(summary.sender, expectedPayer)) {
    return refuse("wrong-payer");
  }

  return {
    granted: true,
    txHash: TransactionHash.toHexString(hash),
    payer: AccountAddress.toBase58(summary.sender),
  };
}

/** The part of an x402 settle response the gate reads. */
export interface SettleOutcome {
  success: boolean;
  transaction: string;
  payer?: string;
}

/**
 * Decides whether a settled x402 payment buys a setup for `estateRef`.
 * The facilitator's report is a precondition, never the proof: the chain is
 * read again here, and a payment can be used once.
 */
export async function grantSetupFee(args: {
  settle: SettleOutcome;
  chain: ChainReader;
  terms: FeeTerms;
  ledger: FeeLedger;
  estateRef: string;
}): Promise<FeeDecision> {
  const { settle, chain, terms, ledger, estateRef } = args;
  if (!settle.success) return refuse("settle-failed");

  let expectedPayer: AccountAddress.Type | undefined;
  if (settle.payer !== undefined) {
    try {
      expectedPayer = AccountAddress.fromBase58(settle.payer);
    } catch {
      return refuse("wrong-payer");
    }
  }

  const decision = await checkFeeTransfer(chain, settle.transaction, terms, expectedPayer);
  if (!decision.granted) return decision;
  if (!ledger.claim(decision.txHash, estateRef)) return refuse("already-used");
  return decision;
}

/** In-memory ledger for tests and single-process use. */
export class MemoryFeeLedger implements FeeLedger {
  private readonly used = new Map<string, string>();

  claim(txHash: string, estateRef: string): boolean {
    const key = txHash.toLowerCase();
    if (this.used.has(key) || this.paidTx(estateRef)) return false;
    this.used.set(key, estateRef);
    return true;
  }

  paidTx(estateRef: string): string | undefined {
    for (const [tx, ref] of this.used) if (ref === estateRef) return tx;
    return undefined;
  }
}
