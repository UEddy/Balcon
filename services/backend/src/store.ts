/**
 * Backend storage on Node's built-in SQLite. Holds nominee salts, sealed
 * notes (encrypted; the notes key is never stored here), and which
 * payments have bought a year for which owner account, the sponsor's spend per day, passkey
 * public keys and session token hashes, the agent's action log, its sponsor
 * top-ups and the claims it opened. No keys,
 * no personal data.
 */
import { DatabaseSync } from "node:sqlite";
import type { EstateRef, NomineeSecret, SecretStore } from "./claims.js";
import { COMMITTED_ATTRIBUTES, type CommittedAttribute } from "./commitment.js";
import { addYear, type YearLedger } from "./yearFee.js";
import type { Reservation, ReservationEnd, SpendLedger } from "./spendCap.js";
import type { PasskeyStore } from "./auth.js";
import type { WebAuthnCredential } from "@simplewebauthn/server";
import { createHash } from "node:crypto";
import type { AccessStore, HeirAccess } from "./handover.js";
import type { TopUpRecord } from "./topUp.js";

/** Who a Telegram chat is linked to: an estate's owner, or the heir behind one commitment. */
export interface TelegramSlot {
  role: "heir" | "owner";
  estate: EstateRef;
  commitment?: Uint8Array;
}

export interface FallbackRow {
  itemCommitment: Uint8Array;
  record: string;
  recordHash: string;
  anchorTx: string | undefined;
  at: number;
}

interface FallbackDbRow {
  item_commitment: Uint8Array;
  record: string;
  record_hash: string;
  anchor_tx: string | null;
  at: number;
}

const fallbackRow = (r: FallbackDbRow): FallbackRow => ({ itemCommitment: new Uint8Array(r.item_commitment), record: r.record, recordHash: r.record_hash, anchorTx: r.anchor_tx ?? undefined, at: r.at });
import type { ActionEntry } from "./heirChat.js";

/** One action-log row as hashed: the same key order and formats for writing and for serving. */
export function logRecord(r: { action: string; contract: string | null; item: number | null; output: string; wording: string; model: string | null; at: number }): string {
  return JSON.stringify({ action: r.action, contract: r.contract, item: r.item, output: r.output, wording: r.wording, model: r.model, at: new Date(r.at).toISOString() });
}

export class Store implements SecretStore, YearLedger, SpendLedger, PasskeyStore, AccessStore {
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
      CREATE TABLE IF NOT EXISTS spend_reservation (
        id TEXT PRIMARY KEY,
        day TEXT NOT NULL,
        amount_micro_ccd TEXT NOT NULL,
        what TEXT NOT NULL,
        sender TEXT,
        nonce TEXT,
        sponsored INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        tx_hash TEXT UNIQUE,
        state TEXT NOT NULL CHECK (state IN ('open', 'settled', 'released', 'kept')),
        final_micro_ccd TEXT
      ) STRICT;
      CREATE TABLE IF NOT EXISTS year_payment (
        tx_hash TEXT PRIMARY KEY,
        account TEXT NOT NULL,
        amount_micro_ccd TEXT NOT NULL,
        paid_at INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS owner_year (
        account TEXT PRIMARY KEY,
        paid_until INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS heir_access (
        token_hash TEXT PRIMARY KEY,
        estate_index TEXT NOT NULL,
        estate_subindex TEXT NOT NULL,
        item_id INTEGER NOT NULL,
        heir TEXT NOT NULL,
        expires_at INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS item_event (
        estate_index TEXT NOT NULL,
        estate_subindex TEXT NOT NULL,
        item_id INTEGER NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('release', 'handover-log')),
        tx_hash TEXT NOT NULL,
        PRIMARY KEY (estate_index, estate_subindex, item_id, kind)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS agent_log_detail (
        seq INTEGER PRIMARY KEY,
        detail TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS liveness_memory (
        estate_index TEXT NOT NULL,
        estate_subindex TEXT NOT NULL,
        memory TEXT NOT NULL,
        PRIMARY KEY (estate_index, estate_subindex)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS open_memory (
        estate_index TEXT NOT NULL,
        estate_subindex TEXT NOT NULL,
        memory TEXT NOT NULL,
        PRIMARY KEY (estate_index, estate_subindex)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS agent_log_anchor (
        day TEXT PRIMARY KEY,
        seq INTEGER NOT NULL,
        chain_hash TEXT NOT NULL,
        tx_hash TEXT NOT NULL,
        at INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS sponsor_top_up (
        tx_hash TEXT PRIMARY KEY,
        day TEXT NOT NULL,
        amount_micro_ccd TEXT NOT NULL,
        at INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS fallback_choice (
        estate_index TEXT NOT NULL,
        estate_subindex TEXT NOT NULL,
        item_commitment BLOB NOT NULL CHECK (length(item_commitment) = 32),
        seq INTEGER NOT NULL,
        record TEXT NOT NULL,
        record_hash TEXT NOT NULL,
        anchor_tx TEXT,
        at INTEGER NOT NULL,
        PRIMARY KEY (estate_index, estate_subindex, item_commitment, seq)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS item_decline (
        estate_index TEXT NOT NULL,
        estate_subindex TEXT NOT NULL,
        item_id INTEGER NOT NULL,
        fallback_record_hash TEXT NOT NULL,
        decline_tx TEXT NOT NULL,
        at INTEGER NOT NULL,
        PRIMARY KEY (estate_index, estate_subindex, item_id)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS telegram_link_token (
        token_hash TEXT PRIMARY KEY,
        role TEXT NOT NULL CHECK (role IN ('heir', 'owner')),
        estate_index TEXT NOT NULL,
        estate_subindex TEXT NOT NULL,
        commitment BLOB,
        expires_at INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS telegram_chat (
        role TEXT NOT NULL CHECK (role IN ('heir', 'owner')),
        estate_index TEXT NOT NULL,
        estate_subindex TEXT NOT NULL,
        commitment BLOB NOT NULL,
        chat_id TEXT NOT NULL,
        PRIMARY KEY (role, estate_index, estate_subindex, commitment, chat_id)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS telegram_sent (
        key TEXT PRIMARY KEY,
        at INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS a2a_payment (
        tx_hash TEXT PRIMARY KEY,
        badge TEXT NOT NULL,
        amount_micro_ccd TEXT NOT NULL,
        at INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS pending_claim (
        id TEXT PRIMARY KEY,
        body TEXT NOT NULL,
        expires_at INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS opened_claims (
        estate_index TEXT NOT NULL,
        estate_subindex TEXT NOT NULL,
        deadline INTEGER NOT NULL,
        tx_hash TEXT NOT NULL,
        PRIMARY KEY (estate_index, estate_subindex, deadline)
      ) STRICT;
    `);
    this.migrateAgentLog();
  }

  /**
   * The action log also holds sponsor top-ups, claims the agent opened,
   * declines, answers to other agents and the liveness watch's decisions. A
   * log made before that only allowed heir chat and paperwork rows, each about
   * one valuable; it is rebuilt once, keeping every row and its hashes.
   */
  private migrateAgentLog(): void {
    const table = `(
        seq INTEGER PRIMARY KEY,
        at INTEGER NOT NULL,
        estate_index TEXT,
        estate_subindex TEXT,
        item_id INTEGER,
        action TEXT NOT NULL CHECK (action IN ('heir-chat', 'paperwork', 'sponsor-top-up', 'open-claims', 'decline', 'a2a-status', 'liveness-decision', 'take-over', 'open-decision')),
        output_hash TEXT NOT NULL,
        wording TEXT NOT NULL,
        model TEXT,
        record_hash TEXT NOT NULL,
        chain_hash TEXT NOT NULL
      ) STRICT`;
    const existing = (this.db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'agent_log'").get() as { sql: string } | undefined)?.sql;
    if (!existing) {
      this.db.exec(`CREATE TABLE agent_log ${table};`);
      return;
    }
    if (existing.includes("'open-decision'")) return;
    this.db.exec(`
      BEGIN;
      CREATE TABLE agent_log_next ${table};
      INSERT INTO agent_log_next SELECT * FROM agent_log;
      DROP TABLE agent_log;
      ALTER TABLE agent_log_next RENAME TO agent_log;
      COMMIT;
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

  /** Every stored salt for one attribute, for the heir lookup. Commitments and salts only; nothing about the heir. */
  secretsFor(attribute: CommittedAttribute): { estate: EstateRef; commitment: Uint8Array; salt: Uint8Array }[] {
    const rows = this.db
      .prepare("SELECT estate_index, estate_subindex, commitment, salt FROM nominee_secret WHERE attribute = ?")
      .all(attribute) as { estate_index: string; estate_subindex: string; commitment: Uint8Array; salt: Uint8Array }[];
    return rows.map((r) => ({
      estate: { index: BigInt(r.estate_index), subindex: BigInt(r.estate_subindex) },
      commitment: new Uint8Array(r.commitment),
      salt: new Uint8Array(r.salt),
    }));
  }

  /** Every salt held for one estate, for the backup's salt escrow. */
  secretsOf(estate: EstateRef): { commitment: Uint8Array; salt: Uint8Array; attribute: CommittedAttribute }[] {
    const rows = this.db
      .prepare("SELECT commitment, salt, attribute FROM nominee_secret WHERE estate_index = ? AND estate_subindex = ?")
      .all(String(estate.index), String(estate.subindex)) as { commitment: Uint8Array; salt: Uint8Array; attribute: string }[];
    return rows
      .filter((r) => (COMMITTED_ATTRIBUTES as readonly string[]).includes(r.attribute))
      .map((r) => ({ commitment: new Uint8Array(r.commitment), salt: new Uint8Array(r.salt), attribute: r.attribute as CommittedAttribute }));
  }

  /** Stores an escrowed salt; one already held for that commitment is kept. */
  putEscrowedSecret(estate: EstateRef, commitment: Uint8Array, secret: NomineeSecret): void {
    this.db
      .prepare("INSERT OR IGNORE INTO nominee_secret VALUES (?, ?, ?, ?, ?)")
      .run(String(estate.index), String(estate.subindex), commitment, secret.salt, secret.attribute);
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

  paidUntil(account: string): number | undefined {
    const row = this.db.prepare("SELECT paid_until FROM owner_year WHERE account = ?").get(account) as { paid_until: number } | undefined;
    return row?.paid_until;
  }

  payment(txHash: string): { account: string; amountMicroCcd: bigint } | undefined {
    const r = this.db.prepare("SELECT account, amount_micro_ccd FROM year_payment WHERE tx_hash = ?").get(txHash.toLowerCase()) as { account: string; amount_micro_ccd: string } | undefined;
    return r ? { account: r.account, amountMicroCcd: BigInt(r.amount_micro_ccd) } : undefined;
  }

  /** Counts a payment once and extends the account by a year, in one transaction, so two first payments cannot both count as first. */
  claimYear(txHash: string, account: string, amountMicroCcd: bigint, due: (first: boolean) => bigint, now: number): { paidUntil: number; fresh: boolean } | { refused: "already-used" | "wrong-amount" } {
    const key = txHash.toLowerCase();
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const used = this.payment(key);
      if (used) {
        this.db.exec("ROLLBACK");
        return used.account === account ? { paidUntil: this.paidUntil(account)!, fresh: false } : { refused: "already-used" };
      }
      const current = this.paidUntil(account);
      if (amountMicroCcd !== due(current === undefined)) {
        this.db.exec("ROLLBACK");
        return { refused: "wrong-amount" };
      }
      const next = addYear(Math.max(now, current ?? 0));
      this.db.prepare("INSERT INTO year_payment VALUES (?, ?, ?, ?)").run(key, account, amountMicroCcd.toString(), now);
      this.db.prepare("INSERT INTO owner_year VALUES (?, ?) ON CONFLICT(account) DO UPDATE SET paid_until = excluded.paid_until").run(account, next);
      this.db.exec("COMMIT");
      return { paidUntil: next, fresh: true };
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  openReservation(r: Reservation): void {
    this.db
      .prepare("INSERT INTO spend_reservation VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, 'open', NULL)")
      .run(r.id, r.day, r.amountMicroCcd.toString(), r.what, r.sender ?? null, r.nonce === undefined ? null : r.nonce.toString(), r.sponsored ? 1 : 0, r.expiresAt);
  }

  setReservationTx(id: string, txHash: string): boolean {
    try {
      return this.db.prepare("UPDATE spend_reservation SET tx_hash = ? WHERE id = ? AND state = 'open' AND tx_hash IS NULL").run(txHash.toLowerCase(), id).changes === 1;
    } catch {
      // The hash is already another reservation's.
      return false;
    }
  }

  closeReservation(id: string, end: ReservationEnd, finalMicroCcd: bigint): Reservation | undefined {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const row = this.db.prepare("SELECT * FROM spend_reservation WHERE id = ? AND state = 'open'").get(id) as ReservationRow | undefined;
      if (!row) {
        this.db.exec("ROLLBACK");
        return undefined;
      }
      const spent = BigInt((this.db.prepare("SELECT micro_ccd FROM sponsor_spend WHERE day = ?").get(row.day) as { micro_ccd: string } | undefined)?.micro_ccd ?? "0");
      const next = spent - BigInt(row.amount_micro_ccd) + finalMicroCcd;
      this.db.prepare("INSERT INTO sponsor_spend VALUES (?, ?) ON CONFLICT(day) DO UPDATE SET micro_ccd = excluded.micro_ccd").run(row.day, (next < 0n ? 0n : next).toString());
      this.db.prepare("UPDATE spend_reservation SET state = ?, final_micro_ccd = ? WHERE id = ?").run(end, finalMicroCcd.toString(), id);
      this.db.exec("COMMIT");
      return reservationOf(row);
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  openReservations(): Reservation[] {
    return (this.db.prepare("SELECT * FROM spend_reservation WHERE state = 'open' ORDER BY expires_at").all() as unknown as ReservationRow[]).map(reservationOf);
  }

  /** What the cap has counted on one UTC day, in microCCD. */
  spent(day: string): bigint {
    return BigInt((this.db.prepare("SELECT micro_ccd FROM sponsor_spend WHERE day = ?").get(day) as { micro_ccd: string } | undefined)?.micro_ccd ?? "0");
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

  /** Heir access to one released valuable's handover plan. Only the token's SHA-256 is stored. */
  putAccess(tokenHash: string, a: HeirAccess): void {
    this.db
      .prepare("INSERT INTO heir_access VALUES (?, ?, ?, ?, ?, ?)")
      .run(tokenHash, String(a.estate.index), String(a.estate.subindex), a.itemId, a.heir, a.expiresAt);
  }

  access(tokenHash: string): HeirAccess | undefined {
    const r = this.db.prepare("SELECT * FROM heir_access WHERE token_hash = ?").get(tokenHash) as
      | { estate_index: string; estate_subindex: string; item_id: number; heir: string; expires_at: number }
      | undefined;
    if (!r) return undefined;
    return { estate: { index: BigInt(r.estate_index), subindex: BigInt(r.estate_subindex) }, itemId: r.item_id, heir: r.heir, expiresAt: r.expires_at };
  }

  /** The first transaction of a kind for an item: its release, or its handover action log. */
  itemEvent(estate: EstateRef, itemId: number, kind: "release" | "handover-log"): string | undefined {
    const r = this.db
      .prepare("SELECT tx_hash FROM item_event WHERE estate_index = ? AND estate_subindex = ? AND item_id = ? AND kind = ?")
      .get(String(estate.index), String(estate.subindex), itemId, kind) as { tx_hash: string } | undefined;
    return r?.tx_hash;
  }

  setItemEvent(estate: EstateRef, itemId: number, kind: "release" | "handover-log", txHash: string): void {
    this.db.prepare("INSERT OR IGNORE INTO item_event VALUES (?, ?, ?, ?, ?)").run(String(estate.index), String(estate.subindex), itemId, kind, txHash);
  }

  /**
   * The agent's action log: one row per answer or draft, holding only hashes
   * and labels. Each row's chain hash is SHA-256(previous chain hash, record
   * hash), so anchoring the head on-chain commits to every row before it.
   */
  logAction(e: ActionEntry): string {
    const record = logRecord({ action: e.action, contract: e.estate ? `${e.estate.index},${e.estate.subindex}` : null, item: e.itemId ?? null, output: e.outputHash, wording: e.wording, model: e.model, at: e.at });
    const recordHash = createHash("sha256").update(record).digest("hex");
    // node:sqlite is synchronous and the server single-threaded, so read and insert cannot interleave.
    {
      const prev = (this.db.prepare("SELECT chain_hash FROM agent_log ORDER BY seq DESC LIMIT 1").get() as { chain_hash: string } | undefined)?.chain_hash ?? "00".repeat(32);
      const chain = createHash("sha256").update(Buffer.from(prev + recordHash, "hex")).digest("hex");
      this.db
        .prepare("INSERT INTO agent_log (at, estate_index, estate_subindex, item_id, action, output_hash, wording, model, record_hash, chain_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .run(e.at, e.estate ? String(e.estate.index) : null, e.estate ? String(e.estate.subindex) : null, e.itemId ?? null, e.action, e.outputHash, e.wording, e.model, recordHash, chain);
      if (e.detail !== undefined) {
        const seq = (this.db.prepare("SELECT seq FROM agent_log ORDER BY seq DESC LIMIT 1").get() as { seq: number }).seq;
        this.db.prepare("INSERT INTO agent_log_detail VALUES (?, ?)").run(seq, e.detail);
      }
      return chain;
    }
  }

  /** The latest row of the action log, if any. */
  agentLogHead(): { seq: number; chainHash: string } | undefined {
    const r = this.db.prepare("SELECT seq, chain_hash FROM agent_log ORDER BY seq DESC LIMIT 1").get() as { seq: number; chain_hash: string } | undefined;
    return r && { seq: r.seq, chainHash: r.chain_hash };
  }

  /** The most recent on-chain anchor of the log head. */
  lastLogAnchor(): { day: string; seq: number; chainHash: string; txHash: string; at: number } | undefined {
    const r = this.db.prepare("SELECT * FROM agent_log_anchor ORDER BY at DESC LIMIT 1").get() as
      | { day: string; seq: number; chain_hash: string; tx_hash: string; at: number }
      | undefined;
    return r && { day: r.day, seq: r.seq, chainHash: r.chain_hash, txHash: r.tx_hash, at: r.at };
  }

  setLogAnchor(a: { day: string; seq: number; chainHash: string; txHash: string; at: number }): void {
    this.db.prepare("INSERT OR REPLACE INTO agent_log_anchor VALUES (?, ?, ?, ?, ?)").run(a.day, a.seq, a.chainHash, a.txHash, a.at);
  }

  /**
   * The public log: each row's exact record (whose SHA-256 is its record hash),
   * its chain hash and, for decisions that have one, the published detail.
   * Labels and hashes only, as written; nothing here names a person or account.
   */
  agentLogEntries(fromSeq: number, limit: number): { seq: number; record: string; recordHash: string; chainHash: string; detail: string | null }[] {
    const rows = this.db
      .prepare(
        "SELECT l.*, d.detail FROM agent_log l LEFT JOIN agent_log_detail d ON d.seq = l.seq WHERE l.seq >= ? ORDER BY l.seq LIMIT ?",
      )
      .all(fromSeq, limit) as { seq: number; at: number; estate_index: string | null; estate_subindex: string | null; item_id: number | null; action: string; output_hash: string; wording: string; model: string | null; record_hash: string; chain_hash: string; detail: string | null }[];
    return rows.map((r) => ({
      seq: r.seq,
      record: logRecord({ action: r.action, contract: r.estate_index === null ? null : `${r.estate_index},${r.estate_subindex}`, item: r.item_id, output: r.output_hash, wording: r.wording, model: r.model, at: r.at }),
      recordHash: r.record_hash,
      chainHash: r.chain_hash,
      detail: r.detail,
    }));
  }

  /** Every on-chain anchor of the log head, oldest first. */
  logAnchors(): { day: string; seq: number; chainHash: string; txHash: string }[] {
    return (this.db.prepare("SELECT day, seq, chain_hash, tx_hash FROM agent_log_anchor ORDER BY seq").all() as { day: string; seq: number; chain_hash: string; tx_hash: string }[]).map((r) => ({
      day: r.day,
      seq: r.seq,
      chainHash: r.chain_hash,
      txHash: r.tx_hash,
    }));
  }

  /** The liveness watch's memory of one estate's current period, kept across restarts. */
  livenessMemory(estate: EstateRef): string | undefined {
    return (this.db.prepare("SELECT memory FROM liveness_memory WHERE estate_index = ? AND estate_subindex = ?").get(String(estate.index), String(estate.subindex)) as { memory: string } | undefined)?.memory;
  }

  setLivenessMemory(estate: EstateRef, memory: string): void {
    this.db.prepare("INSERT OR REPLACE INTO liveness_memory VALUES (?, ?, ?)").run(String(estate.index), String(estate.subindex), memory);
  }

  /** What the open-claims decision remembers about one estate's current deadline, kept across restarts. */
  openMemory(estate: EstateRef): string | undefined {
    return (this.db.prepare("SELECT memory FROM open_memory WHERE estate_index = ? AND estate_subindex = ?").get(String(estate.index), String(estate.subindex)) as { memory: string } | undefined)?.memory;
  }

  setOpenMemory(estate: EstateRef, memory: string): void {
    this.db.prepare("INSERT OR REPLACE INTO open_memory VALUES (?, ?, ?)").run(String(estate.index), String(estate.subindex), memory);
  }

  agentLog(): { seq: number; action: string; outputHash: string; recordHash: string; chainHash: string }[] {
    return (this.db.prepare("SELECT seq, action, output_hash, record_hash, chain_hash FROM agent_log ORDER BY seq").all() as { seq: number; action: string; output_hash: string; record_hash: string; chain_hash: string }[]).map((r) => ({
      seq: r.seq,
      action: r.action,
      outputHash: r.output_hash,
      recordHash: r.record_hash,
      chainHash: r.chain_hash,
    }));
  }

  /** Every fee counted so far, in microCCD: setup fees, years, and other agents' status questions. */
  feesEarned(): bigint {
    const rows = this.db.prepare("SELECT amount_micro_ccd FROM year_payment UNION ALL SELECT amount_micro_ccd FROM a2a_payment").all() as { amount_micro_ccd: string }[];
    return rows.reduce((sum, r) => sum + BigInt(r.amount_micro_ccd), 0n);
  }

  // Fallbacks: what happens to a valuable if its heir declines.

  /** Adds a new version of the owner's choice for one heir's valuable; the latest anchored one is in force. */
  putFallback(estate: EstateRef, itemCommitment: Uint8Array, record: string, recordHash: string, at: number): void {
    const e = [String(estate.index), String(estate.subindex)];
    const seq = ((this.db.prepare("SELECT max(seq) AS m FROM fallback_choice WHERE estate_index = ? AND estate_subindex = ? AND item_commitment = ?").get(...e, itemCommitment) as { m: number | null }).m ?? 0) + 1;
    this.db.prepare("INSERT INTO fallback_choice VALUES (?, ?, ?, ?, ?, ?, NULL, ?)").run(...e, itemCommitment, seq, record, recordHash, at);
  }

  setFallbackAnchor(recordHash: string, anchorTx: string): void {
    this.db.prepare("UPDATE fallback_choice SET anchor_tx = ? WHERE record_hash = ? AND anchor_tx IS NULL").run(anchorTx, recordHash);
  }

  /** Choices not yet anchored, oldest first. */
  unanchoredFallbacks(): { recordHash: string }[] {
    return (this.db.prepare("SELECT record_hash FROM fallback_choice WHERE anchor_tx IS NULL ORDER BY at").all() as { record_hash: string }[]).map((r) => ({ recordHash: r.record_hash }));
  }

  /** The latest anchored choice for one heir's valuable, or the latest one at all with anchored: false. */
  fallback(estate: EstateRef, itemCommitment: Uint8Array): FallbackRow | undefined {
    const e = [String(estate.index), String(estate.subindex)];
    const r = (this.db.prepare("SELECT * FROM fallback_choice WHERE estate_index = ? AND estate_subindex = ? AND item_commitment = ? AND anchor_tx IS NOT NULL ORDER BY seq DESC LIMIT 1").get(...e, itemCommitment) ??
      this.db.prepare("SELECT * FROM fallback_choice WHERE estate_index = ? AND estate_subindex = ? AND item_commitment = ? ORDER BY seq DESC LIMIT 1").get(...e, itemCommitment)) as FallbackDbRow | undefined;
    return r && fallbackRow(r);
  }

  /** Every heir's latest choice in one estate, for anyone to check against the chain. */
  fallbacks(estate: EstateRef): FallbackRow[] {
    const rows = this.db
      .prepare("SELECT f.* FROM fallback_choice f WHERE estate_index = ? AND estate_subindex = ? AND seq = (SELECT max(seq) FROM fallback_choice g WHERE g.estate_index = f.estate_index AND g.estate_subindex = f.estate_subindex AND g.item_commitment = f.item_commitment) ORDER BY at")
      .all(String(estate.index), String(estate.subindex)) as unknown as FallbackDbRow[];
    return rows.map(fallbackRow);
  }

  /** Records a decline once; false if this valuable was already declined. */
  putDecline(estate: EstateRef, itemId: number, fallbackRecordHash: string, declineTx: string, at: number): boolean {
    const r = this.db.prepare("INSERT OR IGNORE INTO item_decline VALUES (?, ?, ?, ?, ?, ?)").run(String(estate.index), String(estate.subindex), itemId, fallbackRecordHash, declineTx, at);
    return r.changes === 1;
  }

  decline(estate: EstateRef, itemId: number): { fallbackRecordHash: string; declineTx: string; at: number } | undefined {
    const r = this.db
      .prepare("SELECT fallback_record_hash, decline_tx, at FROM item_decline WHERE estate_index = ? AND estate_subindex = ? AND item_id = ?")
      .get(String(estate.index), String(estate.subindex), itemId) as { fallback_record_hash: string; decline_tx: string; at: number } | undefined;
    return r && { fallbackRecordHash: r.fallback_record_hash, declineTx: r.decline_tx, at: r.at };
  }

  /** The fallback record a decline used, by its hash. */
  fallbackByHash(recordHash: string): FallbackRow | undefined {
    const r = this.db.prepare("SELECT * FROM fallback_choice WHERE record_hash = ? LIMIT 1").get(recordHash) as FallbackDbRow | undefined;
    return r && fallbackRow(r);
  }

  // Telegram: one-time link tokens (only their SHA-256) and linked chat ids. No names, no numbers.

  putTelegramToken(tokenHash: string, t: TelegramSlot & { expiresAt: number }): void {
    this.db
      .prepare("INSERT INTO telegram_link_token VALUES (?, ?, ?, ?, ?, ?)")
      .run(tokenHash, t.role, String(t.estate.index), String(t.estate.subindex), t.commitment ?? null, t.expiresAt);
  }

  /** Uses a link token once: returns its slot and deletes it, or undefined if unknown or expired. */
  takeTelegramToken(tokenHash: string, now: number): TelegramSlot | undefined {
    const r = this.db.prepare("SELECT * FROM telegram_link_token WHERE token_hash = ?").get(tokenHash) as
      | { role: "heir" | "owner"; estate_index: string; estate_subindex: string; commitment: Uint8Array | null; expires_at: number }
      | undefined;
    this.db.prepare("DELETE FROM telegram_link_token WHERE token_hash = ? OR expires_at < ?").run(tokenHash, now);
    if (!r || r.expires_at < now) return undefined;
    return { role: r.role, estate: { index: BigInt(r.estate_index), subindex: BigInt(r.estate_subindex) }, ...(r.commitment ? { commitment: new Uint8Array(r.commitment) } : {}) };
  }

  linkTelegramChat(slot: TelegramSlot, chatId: string): void {
    this.db
      .prepare("INSERT OR IGNORE INTO telegram_chat VALUES (?, ?, ?, ?, ?)")
      .run(slot.role, String(slot.estate.index), String(slot.estate.subindex), slot.commitment ?? new Uint8Array(0), chatId);
  }

  /** Removes every link of one chat (the person sent /stop). */
  unlinkTelegramChat(chatId: string): number {
    return Number(this.db.prepare("DELETE FROM telegram_chat WHERE chat_id = ?").run(chatId).changes);
  }

  telegramChats(slot: TelegramSlot): string[] {
    return (
      this.db
        .prepare("SELECT chat_id FROM telegram_chat WHERE role = ? AND estate_index = ? AND estate_subindex = ? AND commitment = ?")
        .all(slot.role, String(slot.estate.index), String(slot.estate.subindex), slot.commitment ?? new Uint8Array(0)) as { chat_id: string }[]
    ).map((r) => r.chat_id);
  }

  /** Estates with at least one linked chat. */
  telegramEstates(): EstateRef[] {
    const rows = this.db.prepare("SELECT DISTINCT estate_index, estate_subindex FROM telegram_chat").all() as { estate_index: string; estate_subindex: string }[];
    return rows.map((r) => ({ index: BigInt(r.estate_index), subindex: BigInt(r.estate_subindex) }));
  }

  /** Marks a message as sent once; false if it was already sent. */
  markTelegramSent(key: string, at: number): boolean {
    return this.db.prepare("INSERT OR IGNORE INTO telegram_sent VALUES (?, ?)").run(key, at).changes === 1;
  }

  /** Releases a sent mark, so a message whose sending failed is tried again. */
  unmarkTelegramSent(key: string): void {
    this.db.prepare("DELETE FROM telegram_sent WHERE key = ?").run(key);
  }

  // Answers to other agents, paid over x402: each payment counts once.

  /** Counts a payment once; false if it was already used. */
  useA2aPayment(txHash: string, badge: string, amountMicroCcd: bigint, at: number): boolean {
    return this.db.prepare("INSERT OR IGNORE INTO a2a_payment VALUES (?, ?, ?, ?)").run(txHash.toLowerCase(), badge, amountMicroCcd.toString(), at).changes === 1;
  }

  /** What the executor has sent the sponsor from its fees, in all or on one UTC day. */
  toppedUp(day?: string): bigint {
    const rows = (day === undefined
      ? this.db.prepare("SELECT amount_micro_ccd FROM sponsor_top_up").all()
      : this.db.prepare("SELECT amount_micro_ccd FROM sponsor_top_up WHERE day = ?").all(day)) as { amount_micro_ccd: string }[];
    return rows.reduce((sum, r) => sum + BigInt(r.amount_micro_ccd), 0n);
  }

  recordTopUp(t: TopUpRecord): void {
    this.db.prepare("INSERT INTO sponsor_top_up VALUES (?, ?, ?, ?)").run(t.txHash, t.day, t.amountMicroCcd.toString(), t.at);
  }

  /** Estates this backend holds a nominee salt for: the ones the agent looks after. */
  knownEstates(): EstateRef[] {
    const rows = this.db.prepare("SELECT DISTINCT estate_index, estate_subindex FROM nominee_secret").all() as { estate_index: string; estate_subindex: string }[];
    return rows.map((r) => ({ index: BigInt(r.estate_index), subindex: BigInt(r.estate_subindex) }));
  }

  /** Pending proof requests, kept across a restart until used or expired (claims.ts). */
  pendingClaims(now: () => number = Date.now) {
    return {
      put: (id: string, json: string, expiresAt: number) => {
        this.db.prepare("DELETE FROM pending_claim WHERE expires_at < ?").run(now());
        this.db.prepare("INSERT OR REPLACE INTO pending_claim VALUES (?, ?, ?)").run(id, json, expiresAt);
      },
      get: (id: string) => (this.db.prepare("SELECT body FROM pending_claim WHERE id = ? AND expires_at >= ?").get(id, now()) as { body: string } | undefined)?.body,
      drop: (id: string) => void this.db.prepare("DELETE FROM pending_claim WHERE id = ?").run(id),
    };
  }

  /** The transaction that opened claims on an estate for one missed deadline, if the agent sent it. */
  openedClaims(estate: EstateRef, deadline: number): string | undefined {
    const r = this.db
      .prepare("SELECT tx_hash FROM opened_claims WHERE estate_index = ? AND estate_subindex = ? AND deadline = ?")
      .get(String(estate.index), String(estate.subindex), deadline) as { tx_hash: string } | undefined;
    return r?.tx_hash;
  }

  /**
   * Publishes the record behind older open-claims rows, logged before rows carried one: for each
   * such row, the opening of that estate whose record hashes to the row's output hash. Only an
   * exact hash match is published, so nothing about a row changes. Returns how many it filled in.
   */
  backfillOpenedDetails(detailOf: (estate: EstateRef, deadline: number, txHash: string) => string): number {
    const rows = this.db
      .prepare("SELECT l.seq, l.estate_index, l.estate_subindex, l.output_hash FROM agent_log l LEFT JOIN agent_log_detail d ON d.seq = l.seq WHERE l.action = 'open-claims' AND d.seq IS NULL AND l.estate_index IS NOT NULL")
      .all() as { seq: number; estate_index: string; estate_subindex: string; output_hash: string }[];
    let filled = 0;
    for (const r of rows) {
      const opened = this.db
        .prepare("SELECT deadline, tx_hash FROM opened_claims WHERE estate_index = ? AND estate_subindex = ?")
        .all(r.estate_index, r.estate_subindex) as { deadline: number; tx_hash: string }[];
      const estate = { index: BigInt(r.estate_index), subindex: BigInt(r.estate_subindex) };
      for (const o of opened) {
        const detail = detailOf(estate, o.deadline, o.tx_hash);
        if (createHash("sha256").update(detail).digest("hex") !== r.output_hash) continue;
        this.db.prepare("INSERT OR IGNORE INTO agent_log_detail VALUES (?, ?)").run(r.seq, detail);
        filled += 1;
        break;
      }
    }
    return filled;
  }

  setOpenedClaims(estate: EstateRef, deadline: number, txHash: string): void {
    this.db.prepare("INSERT OR IGNORE INTO opened_claims VALUES (?, ?, ?, ?)").run(String(estate.index), String(estate.subindex), deadline, txHash);
  }

  close(): void {
    this.db.close();
  }
}

interface ReservationRow {
  id: string;
  day: string;
  amount_micro_ccd: string;
  what: string;
  sender: string | null;
  nonce: string | null;
  sponsored: number;
  expires_at: number;
  tx_hash: string | null;
}

function reservationOf(r: ReservationRow): Reservation {
  return {
    id: r.id,
    day: r.day,
    amountMicroCcd: BigInt(r.amount_micro_ccd),
    what: r.what,
    ...(r.sender !== null ? { sender: r.sender } : {}),
    ...(r.nonce !== null ? { nonce: BigInt(r.nonce) } : {}),
    ...(r.sponsored ? { sponsored: true } : {}),
    expiresAt: r.expires_at,
    ...(r.tx_hash !== null ? { txHash: r.tx_hash } : {}),
  };
}
