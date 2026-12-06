/**
 * Backend storage on Node's built-in SQLite. Holds nominee salts, sealed
 * notes (encrypted; the notes key is never stored here), and which
 * payments have bought a setup, the sponsor's spend per day, passkey
 * public keys and session token hashes. No keys,
 * no personal data.
 */
import { DatabaseSync } from "node:sqlite";
import type { EstateRef, NomineeSecret, SecretStore } from "./claims.js";
import { COMMITTED_ATTRIBUTES, type CommittedAttribute } from "./commitment.js";
import type { FeeLedger } from "./setupFee.js";
import type { SpendLedger } from "./spendCap.js";
import type { PasskeyStore } from "./auth.js";
import type { WebAuthnCredential } from "@simplewebauthn/server";

export class Store implements SecretStore, FeeLedger, SpendLedger, PasskeyStore {
  private readonly db: DatabaseSync;

  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS nominee_secret (
        estate_index TEXT NOT NULL,
        estate_subindex TEXT NOT NULL,
        commitment BLOB NOT NULL CHECK (length(commitment) = 32),
        salt BLOB NOT NULL CHECK (length(salt) = 32),
        attribute TEXT NOT NULL,
        PRIMARY KEY (estate_index, estate_subindex, commitment)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS sealed_note (
        estate_index TEXT NOT NULL,
        estate_subindex TEXT NOT NULL,
        sealed_hash BLOB NOT NULL CHECK (length(sealed_hash) = 32),
        commitment BLOB NOT NULL CHECK (length(commitment) = 32),
        sealed BLOB NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (estate_index, estate_subindex, sealed_hash)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS passkey (
        id TEXT PRIMARY KEY,
        account TEXT NOT NULL,
        public_key BLOB NOT NULL,
        counter INTEGER NOT NULL,
        transports TEXT NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS passkey_account ON passkey (account);
      CREATE TABLE IF NOT EXISTS session (
        token_hash TEXT PRIMARY KEY,
        account TEXT NOT NULL,
        expires_at INTEGER NOT NULL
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

  putSecret(estate: EstateRef, commitment: Uint8Array, secret: NomineeSecret): void {
    this.db
      .prepare("INSERT INTO nominee_secret VALUES (?, ?, ?, ?, ?)")
      .run(String(estate.index), String(estate.subindex), commitment, secret.salt, secret.attribute);
  }

  get(estate: EstateRef, commitment: Uint8Array): NomineeSecret | undefined {
    const row = this.db
      .prepare("SELECT salt, attribute FROM nominee_secret WHERE estate_index = ? AND estate_subindex = ? AND commitment = ?")
      .get(String(estate.index), String(estate.subindex), commitment) as { salt: Uint8Array; attribute: string } | undefined;
    if (!row || !(COMMITTED_ATTRIBUTES as readonly string[]).includes(row.attribute)) return undefined;
    return { salt: new Uint8Array(row.salt), attribute: row.attribute as CommittedAttribute };
  }

  addPasskey(c: WebAuthnCredential & { account: string }): void {
    this.db.prepare("INSERT INTO passkey VALUES (?, ?, ?, ?, ?)").run(c.id, c.account, c.publicKey, c.counter, JSON.stringify(c.transports ?? []));
  }

  passkey(id: string): (WebAuthnCredential & { account: string }) | undefined {
    const r = this.db.prepare("SELECT * FROM passkey WHERE id = ?").get(id) as { id: string; account: string; public_key: Uint8Array; counter: number; transports: string } | undefined;
    if (!r) return undefined;
    return { id: r.id, account: r.account, publicKey: new Uint8Array(r.public_key), counter: r.counter, transports: JSON.parse(r.transports) as string[] };
  }

  passkeysOf(account: string): WebAuthnCredential[] {
    const rows = this.db.prepare("SELECT id FROM passkey WHERE account = ?").all(account) as { id: string }[];
    return rows.map((r) => this.passkey(r.id)!);
  }

  setCounter(id: string, counter: number): void {
    this.db.prepare("UPDATE passkey SET counter = ? WHERE id = ?").run(counter, id);
  }

  addSession(tokenHash: string, account: string, expiresAt: number): void {
    this.db.prepare("DELETE FROM session WHERE expires_at < ?").run(Date.now());
    this.db.prepare("INSERT INTO session VALUES (?, ?, ?)").run(tokenHash, account, expiresAt);
  }

  session(tokenHash: string): { account: string; expiresAt: number } | undefined {
    const r = this.db.prepare("SELECT account, expires_at FROM session WHERE token_hash = ?").get(tokenHash) as { account: string; expires_at: number } | undefined;
    return r ? { account: r.account, expiresAt: r.expires_at } : undefined;
  }

  dropSession(tokenHash: string): void {
    this.db.prepare("DELETE FROM session WHERE token_hash = ?").run(tokenHash);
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

  /** Stores a sealed note under its hash. The same note uploaded twice is kept once. */
  putNote(estate: EstateRef, sealedHash: Uint8Array, commitment: Uint8Array, sealed: Uint8Array, now = Date.now()): void {
    this.db
      .prepare("INSERT OR IGNORE INTO sealed_note VALUES (?, ?, ?, ?, ?, ?)")
      .run(String(estate.index), String(estate.subindex), sealedHash, commitment, sealed, now);
  }

  getNote(estate: EstateRef, sealedHash: Uint8Array): Uint8Array | undefined {
    const row = this.db
      .prepare("SELECT sealed FROM sealed_note WHERE estate_index = ? AND estate_subindex = ? AND sealed_hash = ?")
      .get(String(estate.index), String(estate.subindex), sealedHash) as { sealed: Uint8Array } | undefined;
    return row ? new Uint8Array(row.sealed) : undefined;
  }

  /** Notes stored before `before` (ms), to check against the chain for pruning. */
  notesBefore(before: number): { estate: EstateRef; sealedHash: Uint8Array }[] {
    const rows = this.db.prepare("SELECT estate_index, estate_subindex, sealed_hash FROM sealed_note WHERE created_at < ?").all(before) as {
      estate_index: string;
      estate_subindex: string;
      sealed_hash: Uint8Array;
    }[];
    return rows.map((r) => ({ estate: { index: BigInt(r.estate_index), subindex: BigInt(r.estate_subindex) }, sealedHash: new Uint8Array(r.sealed_hash) }));
  }

  deleteNote(estate: EstateRef, sealedHash: Uint8Array): void {
    this.db.prepare("DELETE FROM sealed_note WHERE estate_index = ? AND estate_subindex = ? AND sealed_hash = ?").run(String(estate.index), String(estate.subindex), sealedHash);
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
