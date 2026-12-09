/**
 * Global daily cap on what Balcon pays in fees, across all users: sponsored
 * owner transactions, the sponsor's heartbeat check-ins, and the executor's
 * own transactions (opening claims, anchors, top-ups).
 *
 * Before anything is signed, the transaction's maximum fee (its full energy
 * limit at current chain prices) is reserved against the current UTC day, so
 * the cap can never be overrun by transactions in flight. Once the
 * transaction's outcome is known, the reservation is replaced by what it
 * really cost (the finalized outcome's cost, or sponsor cost for a sponsored
 * one) and the difference is returned to that day. A transaction that never
 * reaches the chain (sending failed, or it expired unused) has its whole
 * reservation returned. When the outcome cannot be known, the maximum stays
 * counted, so the cap errs on the safe side.
 *
 * Note that a transaction the chain rejects still pays its fee, so it counts
 * its real cost like any other finalized transaction.
 */
import { randomUUID } from "node:crypto";

export interface Reservation {
  id: string;
  /** The UTC day it counts against. */
  day: string;
  amountMicroCcd: bigint;
  what: string;
  /** For a sponsored transaction: who sends it and with which nonce, so an unused one can be recognised. */
  sender?: string;
  nonce?: bigint;
  /** True for a transaction the owner's wallet sends with Balcon's sponsor paying. */
  sponsored?: boolean;
  /** After this the transaction can no longer be included. */
  expiresAt: number;
  txHash?: string;
}

export type ReservationEnd = "settled" | "released" | "kept";

export interface SpendLedger {
  /** Adds amount to day's total if the result stays within cap; returns whether it did. Atomic. */
  add(day: string, amountMicroCcd: bigint, capMicroCcd: bigint): { ok: boolean; spentMicroCcd: bigint };
  /** Records an open reservation (its amount already added to its day). */
  openReservation(r: Reservation): void;
  /** Notes the transaction a reservation became; false if it already has one or is closed, or the hash is taken. */
  setReservationTx(id: string, txHash: string): boolean;
  /**
   * Closes an open reservation once, replacing its amount on its day with
   * finalMicroCcd. Returns the reservation, or undefined if it was not open. Atomic.
   */
  closeReservation(id: string, end: ReservationEnd, finalMicroCcd: bigint): Reservation | undefined;
  openReservations(): Reservation[];
}

export class SpendCapReached extends Error {
  constructor() {
    super("daily-cap");
    this.name = "SpendCapReached";
  }
}

/** A reserved fee, to be settled with the real cost, or released if the transaction never landed. */
export interface Spend {
  id: string;
  submitted(txHash: string): void;
  settle(actualMicroCcd: bigint): void;
  release(): void;
}

/** How long an executor or sponsor transaction stays valid (they are built with a 5 minute expiry). */
export const TX_EXPIRY_MS = 5 * 60_000;

export class SpendCap {
  constructor(
    private readonly ledger: SpendLedger,
    private readonly capMicroCcd: bigint,
    private readonly log: (line: string) => void = (l) => console.warn(l),
    private readonly now: () => number = Date.now,
  ) {}

  /** Reserves the maximum fee or throws SpendCapReached, logging the refusal. */
  reserve(amountMicroCcd: bigint, what: string, tx: { sender?: string; nonce?: bigint; expiresAt?: number; sponsored?: boolean } = {}): Spend {
    if (amountMicroCcd < 0n) throw new Error("negative amount");
    const day = new Date(this.now()).toISOString().slice(0, 10);
    const r = this.ledger.add(day, amountMicroCcd, this.capMicroCcd);
    if (!r.ok) {
      this.log(`sponsor daily cap reached on ${day}: refused ${what} needing ${amountMicroCcd} microCCD; spent ${r.spentMicroCcd} of ${this.capMicroCcd}`);
      throw new SpendCapReached();
    }
    const id = randomUUID();
    this.ledger.openReservation({
      id,
      day,
      amountMicroCcd,
      what,
      ...(tx.sender !== undefined ? { sender: tx.sender } : {}),
      ...(tx.nonce !== undefined ? { nonce: tx.nonce } : {}),
      ...(tx.sponsored ? { sponsored: true } : {}),
      expiresAt: tx.expiresAt ?? this.now() + TX_EXPIRY_MS,
    });
    return {
      id,
      submitted: (txHash) => void this.ledger.setReservationTx(id, txHash),
      settle: (actual) => void this.settle(id, actual),
      release: () => void this.release(id),
    };
  }

  /** Replaces a reservation by the transaction's real cost. */
  settle(id: string, actualMicroCcd: bigint): boolean {
    return this.ledger.closeReservation(id, "settled", actualMicroCcd < 0n ? 0n : actualMicroCcd) !== undefined;
  }

  /** Returns a reservation whose transaction never reached the chain. */
  release(id: string): boolean {
    return this.ledger.closeReservation(id, "released", 0n) !== undefined;
  }

  /** Keeps the maximum counted: the outcome cannot be known. */
  keep(id: string): boolean {
    const r = this.ledger.openReservations().find((x) => x.id === id);
    return r !== undefined && this.ledger.closeReservation(id, "kept", r.amountMicroCcd) !== undefined;
  }

  /** The reserved spend this backend handed out for a sponsored transaction the client then sent. */
  submitted(id: string, txHash: string): boolean {
    return this.ledger.setReservationTx(id, txHash);
  }
}

// Settling reservations whose outcome arrives later (sponsored transactions sent by the owner's wallet).

export interface TxOutcome {
  /** finalized: on-chain with these details; pending: not final yet; absent: the node does not know it. */
  state: "finalized" | "pending" | "absent";
  sender?: string;
  /** The sponsoring account, if sponsored. */
  sponsor?: string;
  /** What the payer (sponsor if sponsored, else sender) paid, in microCCD. */
  costMicroCcd?: bigint;
}

export interface SettleDeps {
  cap: SpendCap;
  ledger: Pick<SpendLedger, "openReservations">;
  outcome(txHash: string): Promise<TxOutcome>;
  /** The account's next nonce: if it is not past a reservation's nonce, that nonce was never used. */
  nextNonce(account: string): Promise<bigint>;
  /** The account that pays sponsored transactions. */
  sponsor: string;
  log(line: string): void;
  now(): number;
}

/** A margin after expiry before a transaction is taken as never landed. */
export const EXPIRY_MARGIN_MS = 60_000;

/** One pass over open reservations. Never throws; returns how many it closed. */
export async function settleReservations(d: SettleDeps): Promise<number> {
  let closed = 0;
  for (const r of d.ledger.openReservations()) {
    try {
      const expired = d.now() > r.expiresAt + EXPIRY_MARGIN_MS;
      if (r.txHash) {
        let o: TxOutcome | { state: "unreadable" };
        try {
          o = await d.outcome(r.txHash);
        } catch (e) {
          // Some nodes fail to report certain transactions at all ("Internal error: transaction").
          // Before expiry, try again next pass; after it, the sender's nonce still settles it below.
          if (!expired || !r.sender || r.nonce === undefined) throw e;
          o = { state: "unreadable" };
        }
        if (o.state === "finalized") {
          // The reported transaction must be the one reserved for: same sender, paid by our sponsor if sponsored.
          const matches = (!r.sender || o.sender === r.sender) && (r.sponsored ? o.sponsor === d.sponsor : o.sponsor === undefined);
          if (matches && o.costMicroCcd !== undefined) {
            if (d.cap.settle(r.id, o.costMicroCcd)) closed += 1;
          } else if (expired && d.cap.keep(r.id)) {
            d.log(`spend ${r.id} (${r.what}): reported transaction does not match; its maximum fee stays counted`);
            closed += 1;
          }
        } else if (o.state === "absent" && expired) {
          if (d.cap.release(r.id)) closed += 1;
        }
        if (o.state !== "unreadable") continue;
      }
      if (!expired) continue;
      if (r.sender && r.nonce !== undefined) {
        // Never sent: the account's nonce was not used, so the expired transaction can never land.
        if ((await d.nextNonce(r.sender)) <= r.nonce) {
          if (d.cap.release(r.id)) closed += 1;
        } else if (d.cap.keep(r.id)) closed += 1;
      } else if (d.cap.keep(r.id)) closed += 1;
    } catch (e) {
      d.log(`settling spend ${r.id} failed: ${(e as Error).message}`);
    }
  }
  return closed;
}

export const SETTLE_EVERY_MS = 30_000;

export class MemorySpendLedger implements SpendLedger {
  private readonly days = new Map<string, bigint>();
  private readonly open = new Map<string, Reservation>();
  private readonly hashes = new Set<string>();
  add(day: string, amount: bigint, cap: bigint) {
    const spent = this.days.get(day) ?? 0n;
    if (spent + amount > cap) return { ok: false, spentMicroCcd: spent };
    this.days.set(day, spent + amount);
    return { ok: true, spentMicroCcd: spent + amount };
  }
  spent(day: string): bigint {
    return this.days.get(day) ?? 0n;
  }
  openReservation(r: Reservation) {
    this.open.set(r.id, { ...r });
  }
  setReservationTx(id: string, txHash: string) {
    const r = this.open.get(id);
    const h = txHash.toLowerCase();
    if (!r || r.txHash || this.hashes.has(h)) return false;
    r.txHash = h;
    this.hashes.add(h);
    return true;
  }
  closeReservation(id: string, _end: ReservationEnd, final: bigint) {
    const r = this.open.get(id);
    if (!r) return undefined;
    this.open.delete(id);
    this.days.set(r.day, (this.days.get(r.day) ?? 0n) - r.amountMicroCcd + final);
    return r;
  }
  openReservations() {
    return [...this.open.values()];
  }
}
