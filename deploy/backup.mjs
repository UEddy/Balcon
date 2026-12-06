// Nightly encrypted backup of the Balcon SQLite database (nominee salts,
// passkeys, setup payments). Runs ON THE DROPLET from balcon-backup.timer.
//
//   BALCON_DB_PATH      database to back up (default /var/lib/balcon/balcon.db)
//   BALCON_BACKUP_KEY   64 hex characters (32 bytes), AES-256-GCM key; keep a
//                       copy off the droplet, or the backups cannot be read
//   BALCON_BACKUP_DIR   where encrypted files go: a path off the droplet's disk
//   BALCON_BACKUP_KEEP  how many backups to keep (default 30)
//
// Output file: "BALCONB1" | 12-byte nonce | ciphertext | 16-byte GCM tag.
// The plaintext copy exists only in a private temporary directory and is
// deleted before exit.
import { createCipheriv, randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync, backup } from "node:sqlite";

export const MAGIC = Buffer.from("BALCONB1", "ascii");

function fail(msg) {
  console.error(`balcon backup: ${msg}`);
  process.exit(1);
}

const dbPath = process.env.BALCON_DB_PATH || "/var/lib/balcon/balcon.db";
const keyHex = process.env.BALCON_BACKUP_KEY || "";
const dir = process.env.BALCON_BACKUP_DIR || "";
const keep = Number(process.env.BALCON_BACKUP_KEEP || "30");
if (!/^[0-9a-fA-F]{64}$/.test(keyHex)) fail("BALCON_BACKUP_KEY must be 64 hex characters");
if (!dir) fail("BALCON_BACKUP_DIR is not set");
if (!Number.isInteger(keep) || keep < 1) fail("BALCON_BACKUP_KEEP must be a positive whole number");

const tmp = mkdtempSync(join(tmpdir(), "balcon-backup-"));
try {
  const snapshot = join(tmp, "snapshot.db");
  const source = new DatabaseSync(dbPath, { readOnly: true });
  await backup(source, snapshot);
  source.close();

  const check = new DatabaseSync(snapshot, { readOnly: true });
  const integrity = check.prepare("PRAGMA integrity_check").get();
  check.close();
  if (Object.values(integrity)[0] !== "ok") fail("snapshot failed the integrity check");

  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(keyHex, "hex"), nonce);
  cipher.setAAD(MAGIC);
  const body = Buffer.concat([cipher.update(readFileSync(snapshot)), cipher.final()]);
  const name = `balcon-${new Date().toISOString().replace(/[-:.]/g, "")}.db.enc`;
  const partial = join(dir, `.${name}.partial`);
  writeFileSync(partial, Buffer.concat([MAGIC, nonce, body, cipher.getAuthTag()]), { mode: 0o600 });
  renameSync(partial, join(dir, name));

  const all = readdirSync(dir).filter((f) => /^balcon-\d{8}T\d+Z\.db\.enc$/.test(f)).sort();
  for (const old of all.slice(0, Math.max(0, all.length - keep))) rmSync(join(dir, old));
  console.log(`balcon backup: wrote ${name}; keeping ${Math.min(all.length, keep)}`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
