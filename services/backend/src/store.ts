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
import type { SpendLedger } from "./spendCap.js";
import type { PasskeyStore } from "./auth.js";
import type { WebAuthnCredential } from "@simplewebauthn/server";
import { createHash } from "node:crypto";
import type { AccessStore, HeirAccess } from "./handover.js";
import type { TopUpRecord } from "./topUp.js";
import type { ActionEntry } from "./heirChat.js";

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
   * The action log also holds sponsor top-ups and claims the agent opened. A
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
        action TEXT NOT NULL CHECK (action IN ('heir-chat', 'paperwork', 'sponsor-top-up', 'open-claims')),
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
    if (existing.includes("'sponsor-top-up'")) return;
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
    const record = JSON.stringify({
      action: e.action,
      contract: e.estate ? `${e.estate.index},${e.estate.subindex}` : null,
      item: e.itemId ?? null,
      output: e.outputHash,
      wording: e.wording,
      model: e.model,
      at: new Date(e.at).toISOString(),
    });
    const recordHash = createHash("sha256").update(record).digest("hex");
    // node:sqlite is synchronous and the server single-threaded, so read and insert cannot interleave.
    {
      const prev = (this.db.prepare("SELECT chain_hash FROM agent_log ORDER BY seq DESC LIMIT 1").get() as { chain_hash: string } | undefined)?.chain_hash ?? "00".repeat(32);
      const chain = createHash("sha256").update(Buffer.from(prev + recordHash, "hex")).digest("hex");
      this.db
        .prepare("INSERT INTO agent_log (at, estate_index, estate_subindex, item_id, action, output_hash, wording, model, record_hash, chain_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .run(e.at, e.estate ? String(e.estate.index) : null, e.estate ? String(e.estate.subindex) : null, e.itemId ?? null, e.action, e.outputHash, e.wording, e.model, recordHash, chain);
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

  agentLog(): { seq: number; action: string; outputHash: string; recordHash: string; chainHash: string }[] {
    return (this.db.prepare("SELECT seq, action, output_hash, record_hash, chain_hash FROM agent_log ORDER BY seq").all() as { seq: number; action: string; output_hash: string; record_hash: string; chain_hash: string }[]).map((r) => ({
      seq: r.seq,
      action: r.action,
      outputHash: r.output_hash,
      recordHash: r.record_hash,
      chainHash: r.chain_hash,
    }));
  }

  /** Every fee counted so far: setup fees and years, in microCCD. */
  feesEarned(): bigint {
    const rows = this.db.prepare("SELECT amount_micro_ccd FROM year_payment").all() as { amount_micro_ccd: string }[];
    return rows.reduce((sum, r) => sum + BigInt(r.amount_micro_ccd), 0n);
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

  /** The transaction that opened claims on an estate for one missed deadline, if the agent sent it. */
  openedClaims(estate: EstateRef, deadline: number): string | undefined {
    const r = this.db
      .prepare("SELECT tx_hash FROM opened_claims WHERE estate_index = ? AND estate_subindex = ? AND deadline = ?")
      .get(String(estate.index), String(estate.subindex), deadline) as { tx_hash: string } | undefined;
    return r?.tx_hash;
  }

  setOpenedClaims(estate: EstateRef, deadline: number, txHash: string): void {
    this.db.prepare("INSERT OR IGNORE INTO opened_claims VALUES (?, ?, ?, ?)").run(String(estate.index), String(estate.subindex), deadline, txHash);
  }

  close(): void {
    this.db.close();
  }
}
