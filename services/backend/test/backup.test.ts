import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { Store } from "../src/store.js";

const BACKUP = new URL("../../../deploy/backup.mjs", import.meta.url).pathname;
const RESTORE = new URL("../../../deploy/restore-backup.mjs", import.meta.url).pathname;
const KEY = "3a".repeat(32);
let dir = "";
afterEach(() => dir && rmSync(dir, { recursive: true, force: true }));

const run = (script: string, args: string[], env: Record<string, string>) =>
  execFileSync(process.execPath, [script, ...args], { env: { PATH: process.env.PATH ?? "", ...env }, stdio: "pipe" }).toString();

describe("encrypted database backup", () => {
  it("backs up, encrypts, keeps the newest N, and restores the same salts", () => {
    dir = mkdtempSync(join(tmpdir(), "balcon-bk-"));
    const db = join(dir, "balcon.db");
    const out = join(dir, "backups");
    execFileSync("mkdir", [out]);
    const store = new Store(db);
    const commitment = new Uint8Array(32).fill(1);
    store.putSecret({ index: 7001n, subindex: 0n }, commitment, { salt: new Uint8Array(32).fill(9), attribute: "idDocNo" });
    const env = { BALCON_DB_PATH: db, BALCON_BACKUP_KEY: KEY, BALCON_BACKUP_DIR: out, BALCON_BACKUP_KEEP: "2" };
    for (let i = 0; i < 3; i++) run(BACKUP, [], env);
    store.close();
    const files = readdirSync(out);
    expect(files).toHaveLength(2);
    const file = join(out, files.sort().at(-1)!);
    const raw = readFileSync(file);
    expect(raw.subarray(0, 8).toString()).toBe("BALCONB1");
    expect(raw.includes(Buffer.from("nominee_secret"))).toBe(false);

    const restored = join(dir, "restored.db");
    run(RESTORE, [file, restored], { BALCON_BACKUP_KEY: KEY });
    const back = new Store(restored);
    expect(back.get({ index: 7001n, subindex: 0n }, commitment)).toEqual({ salt: new Uint8Array(32).fill(9), attribute: "idDocNo" });
    back.close();
  });

  it("refuses a wrong key or an altered file, and a missing configuration", () => {
    dir = mkdtempSync(join(tmpdir(), "balcon-bk-"));
    const db = join(dir, "balcon.db");
    new Store(db).close();
    run(BACKUP, [], { BALCON_DB_PATH: db, BALCON_BACKUP_KEY: KEY, BALCON_BACKUP_DIR: dir });
    const file = join(dir, readdirSync(dir).find((f) => f.endsWith(".db.enc"))!);
    expect(() => run(RESTORE, [file, join(dir, "a.db")], { BALCON_BACKUP_KEY: "3b".repeat(32) })).toThrow();
    const raw = readFileSync(file);
    raw[30] = raw[30]! ^ 1;
    writeFileSync(file, raw);
    expect(() => run(RESTORE, [file, join(dir, "b.db")], { BALCON_BACKUP_KEY: KEY })).toThrow();
    expect(() => run(BACKUP, [], { BALCON_DB_PATH: db, BALCON_BACKUP_DIR: dir })).toThrow(/BALCON_BACKUP_KEY/);
    expect(() => run(BACKUP, [], { BALCON_DB_PATH: db, BALCON_BACKUP_KEY: KEY })).toThrow(/BALCON_BACKUP_DIR/);
  });
});
