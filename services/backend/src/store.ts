/**
 * Backend storage on Node's built-in SQLite. Holds nominee salts and which
 * payments have bought a setup. No keys, no personal data.
 */
import { DatabaseSync } from "node:sqlite";
import type { EstateRef, NomineeSecret, SecretStore } from "./claims.js";
import { COMMITTED_ATTRIBUTES, type CommittedAttribute } from "./commitment.js";
import type { FeeLedger } from "./setupFee.js";

export class Store implements SecretStore, FeeLedger {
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
      CREATE TABLE IF NOT EXISTS fee_payment (
        tx_hash TEXT PRIMARY KEY,
        estate_ref TEXT NOT NULL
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

  claim(txHash: string, estateRef: string): boolean {
    const r = this.db.prepare("INSERT OR IGNORE INTO fee_payment VALUES (?, ?)").run(txHash.toLowerCase(), estateRef);
    return r.changes === 1;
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
