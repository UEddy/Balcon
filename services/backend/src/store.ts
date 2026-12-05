/**
 * Backend storage on Node's built-in SQLite. Holds nominee salts and which
 * payments have bought a setup, and the sponsor's spend per day. No keys,
 * no personal data.
 */
import { DatabaseSync } from "node:sqlite";
import type { EstateRef, NomineeSecret, SecretStore } from "./claims.js";
import { COMMITTED_ATTRIBUTES, type CommittedAttribute } from "./commitment.js";
import type { FeeLedger } from "./setupFee.js";
import type { SpendLedger } from "./spendCap.js";

export class Store implements SecretStore, FeeLedger, SpendLedger {
  private readonly db: DatabaseSync;

  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS nominee_secret (
        estate_index TEXT NOT NULL,
        estate_subindex TEXT NOT NULL,
        item_id INTEGER NOT NULL,
        salt BLOB NOT NULL CHECK (length(salt) = 32),
        attribute TEXT NOT NULL,
        PRIMARY KEY (estate_index, estate_subindex, item_id)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS release_watch (
        estate_index TEXT NOT NULL,
        estate_subindex TEXT NOT NULL,
        PRIMARY KEY (estate_index, estate_subindex)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS sponsor_spend (
        day TEXT PRIMARY KEY,
        micro_ccd TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS fee_payment (
        tx_hash TEXT PRIMARY KEY,
        estate_ref TEXT NOT NULL UNIQUE
      ) STRICT;
    `);
  }

  putSecret(estate: EstateRef, itemId: number, secret: NomineeSecret): void {
    this.db
      .prepare("INSERT INTO nominee_secret VALUES (?, ?, ?, ?, ?)")
      .run(String(estate.index), String(estate.subindex), itemId, secret.salt, secret.attribute);
  }

  get(estate: EstateRef, itemId: number): NomineeSecret | undefined {
    const row = this.db
      .prepare("SELECT salt, attribute FROM nominee_secret WHERE estate_index = ? AND estate_subindex = ? AND item_id = ?")
      .get(String(estate.index), String(estate.subindex), itemId) as { salt: Uint8Array; attribute: string } | undefined;
    if (!row || !(COMMITTED_ATTRIBUTES as readonly string[]).includes(row.attribute)) return undefined;
    return { salt: new Uint8Array(row.salt), attribute: row.attribute as CommittedAttribute };
  }

  /** The payment that bought this estate's setup, if any. */
  paidTx(estateRef: string): string | undefined {
    const row = this.db.prepare("SELECT tx_hash FROM fee_payment WHERE estate_ref = ?").get(estateRef) as { tx_hash: string } | undefined;
    return row?.tx_hash;
  }

  /** Records a payment once; refused if the payment or the estate was already used. */
  claim(txHash: string, estateRef: string): boolean {
    const r = this.db.prepare("INSERT OR IGNORE INTO fee_payment VALUES (?, ?)").run(txHash.toLowerCase(), estateRef);
    return r.changes === 1;
  }

  add(day: string, amountMicroCcd: bigint, capMicroCcd: bigint): { ok: boolean; spentMicroCcd: bigint } {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const row = this.db.prepare("SELECT micro_ccd FROM sponsor_spend WHERE day = ?").get(day) as { micro_ccd: string } | undefined;
      const spent = row ? BigInt(row.micro_ccd) : 0n;
      if (spent + amountMicroCcd > capMicroCcd) {
        this.db.exec("ROLLBACK");
        return { ok: false, spentMicroCcd: spent };
      }
      const next = spent + amountMicroCcd;
      this.db.prepare("INSERT INTO sponsor_spend VALUES (?, ?) ON CONFLICT(day) DO UPDATE SET micro_ccd = excluded.micro_ccd").run(day, next.toString());
      this.db.exec("COMMIT");
      return { ok: true, spentMicroCcd: next };
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  /** Estates with an attestation this backend made, until they settle. */
  watch(estate: EstateRef): void {
    this.db.prepare("INSERT OR IGNORE INTO release_watch VALUES (?, ?)").run(String(estate.index), String(estate.subindex));
  }

  unwatch(estate: EstateRef): void {
    this.db.prepare("DELETE FROM release_watch WHERE estate_index = ? AND estate_subindex = ?").run(String(estate.index), String(estate.subindex));
  }

  watched(): EstateRef[] {
    const rows = this.db.prepare("SELECT estate_index, estate_subindex FROM release_watch").all() as { estate_index: string; estate_subindex: string }[];
    return rows.map((r) => ({ index: BigInt(r.estate_index), subindex: BigInt(r.estate_subindex) }));
  }

  close(): void {
    this.db.close();
  }
}
