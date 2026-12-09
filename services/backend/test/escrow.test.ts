import { generateKeyPairSync, randomBytes } from "node:crypto";
import { AccountAddress, buildBasicAccountSigner, signMessage, type AccountInfo } from "@concordium/web-sdk";
import { describe, expect, it } from "vitest";
import { checkKeyProof, EscrowFile, importEscrow, KeyProof, keyProofMessage, openSalt, sealEstate, sealSalt, type ImportDeps } from "../src/escrow.js";
import { loadNotesKey } from "../src/notes.js";
import { Store } from "../src/store.js";

const NET = "ccd:4221332d34e1694168c2a0c0b3fd0f27";
const ESTATE = { index: 13400n, subindex: 0n };
const BACKUP = "4UC8o4m8AgTxt5VBFMdLwMCwwJQVJwjesNzW7RPXkACynrULmd";
const BALCON = "3kBx2h5Y2veb4hZgAJWPrr8RyQESKm5TjzF3ti1QQ4VSYLwK1G";
const salt = (n: number) => new Uint8Array(32).fill(n);
const commitment = (n: number) => new Uint8Array(32).fill(100 + n);

async function notesKey() {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  return loadNotesKey(privateKey.export({ format: "der", type: "pkcs8" }).toString("base64"));
}

describe("salt escrow for the backup executor", () => {
  it("opens only with the backup's key and only for the same estate, heir and attribute", async () => {
    const key = await notesKey();
    const other = await notesKey();
    const ctx = { network: NET, estate: ESTATE, commitment: commitment(1), attribute: "idDocNo" as const };
    const sealed = await sealSalt(key.publicRaw, salt(1), ctx);
    expect(await openSalt(key, sealed, ctx)).toEqual(salt(1));
    await expect(openSalt(other, sealed, ctx)).rejects.toThrow();
    await expect(openSalt(key, sealed, { ...ctx, estate: { index: 13401n, subindex: 0n } })).rejects.toThrow();
    await expect(openSalt(key, sealed, { ...ctx, commitment: commitment(2) })).rejects.toThrow();
    await expect(openSalt(key, sealed, { ...ctx, attribute: "nationalIdNo" })).rejects.toThrow();
    await expect(openSalt(key, sealed, { ...ctx, network: "ccd:other" })).rejects.toThrow();
    const flipped = new Uint8Array(sealed);
    flipped[100] = (flipped[100] ?? 0) ^ 1;
    await expect(openSalt(key, flipped, ctx)).rejects.toThrow();
  });

  it("carries every salt of an estate to the backup's store, and holds none in the clear", async () => {
    const balcon = new Store(":memory:");
    balcon.putSecret(ESTATE, commitment(1), { salt: salt(1), attribute: "idDocNo" });
    balcon.putSecret(ESTATE, commitment(2), { salt: salt(2), attribute: "nationalIdNo" });
    balcon.putSecret({ index: 1n, subindex: 0n }, commitment(3), { salt: salt(3), attribute: "idDocNo" });
    const key = await notesKey();
    const file = EscrowFile.parse(JSON.parse(JSON.stringify(await sealEstate(balcon.secretsOf(ESTATE), ESTATE, NET, key.publicRaw))));
    expect(file.entries).toHaveLength(2);
    const text = JSON.stringify(file);
    for (const n of [1, 2]) {
      expect(text).not.toContain(Buffer.from(salt(n)).toString("hex"));
      expect(text).not.toContain(Buffer.from(salt(n)).toString("base64"));
    }

    const backup = new Store(":memory:");
    const deps: ImportDeps = {
      network: NET,
      key,
      executor: BACKUP,
      isBalconEstate: async () => true,
      roles: async () => ({ executor: BALCON, backup: BACKUP }),
      put: (e, c, s, attribute) => backup.putEscrowedSecret(e, c, { salt: s, attribute }),
    };
    expect(await importEscrow(deps, file)).toEqual({ ok: true, estate: ESTATE, stored: 2 });
    expect(backup.get(ESTATE, commitment(1))).toEqual({ salt: salt(1), attribute: "idDocNo" });
    expect(backup.get(ESTATE, commitment(2))).toEqual({ salt: salt(2), attribute: "nationalIdNo" });
    expect(backup.knownEstates()).toEqual([ESTATE]);
    // Importing twice changes nothing.
    expect(await importEscrow(deps, file)).toEqual({ ok: true, estate: ESTATE, stored: 2 });
    expect(backup.secretsOf(ESTATE)).toHaveLength(2);
  });

  it("stores nothing unless this backend is the estate's backup or executor and every salt opens", async () => {
    const key = await notesKey();
    const secrets = [
      { commitment: commitment(1), salt: salt(1), attribute: "idDocNo" as const },
      { commitment: commitment(2), salt: salt(2), attribute: "idDocNo" as const },
    ];
    const file = await sealEstate(secrets, ESTATE, NET, key.publicRaw);
    const stored: unknown[] = [];
    const deps: ImportDeps = {
      network: NET,
      key,
      executor: BACKUP,
      isBalconEstate: async () => true,
      roles: async () => ({ executor: BALCON, backup: BACKUP }),
      put: (...a) => stored.push(a),
    };
    expect(await importEscrow({ ...deps, roles: async () => ({ executor: BALCON, backup: null }) }, file)).toEqual({ ok: false, reason: "not-executor-or-backup" });
    expect(await importEscrow({ ...deps, isBalconEstate: async () => false }, file)).toEqual({ ok: false, reason: "not-a-balcon-estate" });
    expect(await importEscrow({ ...deps, network: "ccd:other" }, file)).toEqual({ ok: false, reason: "wrong-network" });
    expect(await importEscrow({ ...deps, key: await notesKey() }, file)).toEqual({ ok: false, reason: "not-for-this-backend" });
    // One entry moved to another commitment: nothing is stored, not even the good one.
    const moved = { ...file, entries: [file.entries[0]!, { ...file.entries[1]!, commitment: Buffer.from(commitment(9)).toString("hex") }] };
    expect(await importEscrow(deps, moved)).toEqual({ ok: false, reason: "bad-sealed-salt" });
    expect(stored).toEqual([]);
  });
});

describe("the backup's key proof, checked before any salt is sealed", () => {
  function accountKey() {
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    const priv = privateKey.export({ format: "der", type: "pkcs8" }).subarray(-32).toString("hex");
    const pub = publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("hex");
    return { signer: buildBasicAccountSigner(priv), verifyKey: pub };
  }
  const info = (address: string, verifyKey: string) =>
    ({
      accountAddress: AccountAddress.fromBase58(address),
      accountThreshold: 1,
      accountCredentials: { 0: { value: { contents: { credentialPublicKeys: { threshold: 1, keys: { 0: { schemeId: "Ed25519", verifyKey } } } } } } },
    }) as unknown as Pick<AccountInfo, "accountThreshold" | "accountCredentials" | "accountAddress">;

  async function proofFor(address: string, signer: ReturnType<typeof accountKey>["signer"], notesHex: string, nonce: string, network = NET) {
    const signature = await signMessage(AccountAddress.fromBase58(address), keyProofMessage(network, notesHex, nonce), signer);
    return KeyProof.parse(JSON.parse(JSON.stringify({ executor: address, notesPublicKeyHex: notesHex, signature })));
  }

  it("accepts a proof signed with the backup account's key over this nonce and returns its notes key", async () => {
    const k = accountKey();
    const notes = Buffer.from((await notesKey()).publicRaw).toString("hex");
    const nonce = randomBytes(32).toString("hex");
    const key = await checkKeyProof(await proofFor(BACKUP, k.signer, notes, nonce), NET, nonce, info(BACKUP, k.verifyKey));
    expect(Buffer.from(key).toString("hex")).toEqual(notes);
  });

  it("refuses a server that only claims to be the backup, an old nonce, a swapped notes key or another account", async () => {
    const k = accountKey();
    const impostor = accountKey();
    const notes = Buffer.from((await notesKey()).publicRaw).toString("hex");
    const otherNotes = Buffer.from((await notesKey()).publicRaw).toString("hex");
    const nonce = randomBytes(32).toString("hex");
    const backup = info(BACKUP, k.verifyKey);
    // Says it is the backup, signs with a key that is not the backup's.
    await expect(checkKeyProof(await proofFor(BACKUP, impostor.signer, notes, nonce), NET, nonce, backup)).rejects.toThrow(/not signed/);
    // A real proof replayed for a new nonce.
    await expect(checkKeyProof(await proofFor(BACKUP, k.signer, notes, nonce), NET, randomBytes(32).toString("hex"), backup)).rejects.toThrow(/not signed/);
    // A real proof with the notes key swapped for an attacker's.
    const real = await proofFor(BACKUP, k.signer, notes, nonce);
    await expect(checkKeyProof({ ...real, notesPublicKeyHex: otherNotes }, NET, nonce, backup)).rejects.toThrow(/not signed/);
    // Signed for another network.
    await expect(checkKeyProof(await proofFor(BACKUP, k.signer, notes, nonce, "ccd:other"), NET, nonce, backup)).rejects.toThrow(/not signed/);
    // Signed by some other account.
    await expect(checkKeyProof(await proofFor(BALCON, k.signer, notes, nonce), NET, nonce, backup)).rejects.toThrow(/does not sign as/);
  });
});
