// Decrypts one Balcon backup into a SQLite file. Runs wherever you restore:
//   BALCON_BACKUP_KEY=<64 hex> node restore-backup.mjs <file.db.enc> <output.db>
// Refuses any file that was altered or encrypted with another key.
import { createDecipheriv } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const [input, output] = process.argv.slice(2);
const keyHex = process.env.BALCON_BACKUP_KEY || "";
if (!input || !output) throw new Error("usage: restore-backup.mjs <file.db.enc> <output.db>");
if (!/^[0-9a-fA-F]{64}$/.test(keyHex)) throw new Error("BALCON_BACKUP_KEY must be 64 hex characters");
if (existsSync(output)) throw new Error(`${output} exists; choose a new path`);

const data = readFileSync(input);
const magic = data.subarray(0, 8);
if (magic.toString("ascii") !== "BALCONB1") throw new Error("not a Balcon backup");
const decipher = createDecipheriv("aes-256-gcm", Buffer.from(keyHex, "hex"), data.subarray(8, 20));
decipher.setAAD(magic);
decipher.setAuthTag(data.subarray(data.length - 16));
const plain = Buffer.concat([decipher.update(data.subarray(20, data.length - 16)), decipher.final()]);
writeFileSync(output, plain, { mode: 0o600 });

const db = new DatabaseSync(output, { readOnly: true });
const integrity = Object.values(db.prepare("PRAGMA integrity_check").get())[0];
db.close();
if (integrity !== "ok") throw new Error("restored database failed the integrity check");
console.log(`restored ${output}`);
