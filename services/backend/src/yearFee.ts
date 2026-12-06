/**
 * The yearly fee.
 *
 * An owner account pays the executor once a year. The backend never trusts a
 * client's word for a payment: a year is granted only when the node itself
 * says the transfer is finalized, succeeded, went to the executor account,
 * moved exactly the fee, was sent by the paying owner, and has not been
 * counted before. Each payment adds one year from the later of now or the
 * current paid-until date.
 *
 * A lapsed year pauses only sponsored edits and new estates. Check-ins,
 * withdraw, heir claims, attest and release never read this ledger.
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

/** How long before expiry the dashboard offers renewal. */
export const RENEW_WINDOW_MS = 30 * 24 * 3_600_000;

/** One calendar year after `from` (UTC). */
export function addYear(from: number): number {
  const d = new Date(from);
  d.setUTCFullYear(d.getUTCFullYear() + 1);
  return d.getTime();
}

/** Records paid years per owner account. */
export interface YearLedger {
  /** Milliseconds since epoch the account is paid until, if it ever paid. */
  paidUntil(account: string): number | undefined;
  /**
   * Counts a payment once. A new payment extends the account by one year from
   * the later of `now` or its paid-until date. The same payment shown again
   * by the same account changes nothing and returns the current date; shown
   * for another account it is refused (undefined).
   */
  claimYear(txHash: string, account: string, now: number): { paidUntil: number; fresh: boolean } | undefined;
}

/** True while the account's paid year runs. */
export const yearActive = (ledger: Pick<YearLedger, "paidUntil">, account: string, now: number) => (ledger.paidUntil(account) ?? 0) > now;

export type FeeRefusal =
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
  | { granted: true; txHash: string; payer: string; memoHex: string | undefined }
  | { granted: false; reason: FeeRefusal };

const refuse = (reason: FeeRefusal): FeeDecision => ({ granted: false, reason });

/**
 * Checks one transaction on-chain against the fee terms. Pure read: it grants
 * nothing and records nothing. Returns the transfer's memo bytes (hex), if any.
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
    memoHex: summary.transactionType === TransactionKindString.TransferWithMemo ? summary.memo.memo.toLowerCase() : undefined,
  };
}

/**
 * Grants a year to `payer` for a transfer it sent, read again from the chain.
 * A payment counts once.
 */
export async function grantYear(args: {
  chain: ChainReader;
  txHash: string;
  payer: AccountAddress.Type;
  terms: FeeTerms;
  ledger: YearLedger;
  now: number;
}): Promise<(Extract<FeeDecision, { granted: true }> & { paidUntil: number; fresh: boolean }) | Extract<FeeDecision, { granted: false }>> {
  const decision = await checkFeeTransfer(args.chain, args.txHash, args.terms, args.payer);
  if (!decision.granted) return decision;
  const r = args.ledger.claimYear(decision.txHash, decision.payer, args.now);
  if (!r) return { granted: false, reason: "already-used" };
  return { ...decision, ...r };
}

/** In-memory ledger for tests and single-process use. */
export class MemoryYearLedger implements YearLedger {
  private readonly used = new Map<string, string>();
  private readonly until = new Map<string, number>();

  paidUntil(account: string): number | undefined {
    return this.until.get(account);
  }

  claimYear(txHash: string, account: string, now: number) {
    const key = txHash.toLowerCase();
    const by = this.used.get(key);
    if (by !== undefined) return by === account ? { paidUntil: this.until.get(account)!, fresh: false } : undefined;
    const next = addYear(Math.max(now, this.until.get(account) ?? 0));
    this.used.set(key, account);
    this.until.set(account, next);
    return { paidUntil: next, fresh: true };
  }

  /** Test helper: sets an account's paid-until date directly. */
  set(account: string, paidUntil: number): void {
    this.until.set(account, paidUntil);
  }
}
