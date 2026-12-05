/**
 * Global daily cap on what the sponsor account pays in fees, across all
 * users. Before the sponsor signs anything, the transaction's maximum fee
 * (its full energy limit at current chain prices) is reserved against the
 * current UTC day. A reservation is never returned, even if the owner never
 * submits the transaction, so the cap errs on the safe side.
 */
export interface SpendLedger {
  /** Adds amount to day's total if the result stays within cap; returns whether it did. Atomic. */
  add(day: string, amountMicroCcd: bigint, capMicroCcd: bigint): { ok: boolean; spentMicroCcd: bigint };
}

export class SpendCapReached extends Error {
  constructor() {
    super("daily-cap");
    this.name = "SpendCapReached";
  }
}

export class SpendCap {
  constructor(
    private readonly ledger: SpendLedger,
    private readonly capMicroCcd: bigint,
    private readonly log: (line: string) => void = (l) => console.warn(l),
    private readonly now: () => number = Date.now,
  ) {}

  /** Reserves the fee or throws SpendCapReached, logging the refusal. */
  reserve(amountMicroCcd: bigint, what: string): void {
    if (amountMicroCcd < 0n) throw new Error("negative amount");
    const day = new Date(this.now()).toISOString().slice(0, 10);
    const r = this.ledger.add(day, amountMicroCcd, this.capMicroCcd);
    if (!r.ok) {
      this.log(`sponsor daily cap reached on ${day}: refused ${what} needing ${amountMicroCcd} microCCD; spent ${r.spentMicroCcd} of ${this.capMicroCcd}`);
      throw new SpendCapReached();
    }
  }
}

export class MemorySpendLedger implements SpendLedger {
  private readonly days = new Map<string, bigint>();
  add(day: string, amount: bigint, cap: bigint) {
    const spent = this.days.get(day) ?? 0n;
    if (spent + amount > cap) return { ok: false, spentMicroCcd: spent };
    this.days.set(day, spent + amount);
    return { ok: true, spentMicroCcd: spent + amount };
  }
}
