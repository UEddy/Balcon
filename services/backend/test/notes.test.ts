import { generateKeyPairSync, webcrypto } from "node:crypto";
import { AccountAddress } from "@concordium/web-sdk";
import { describe, expect, it } from "vitest";
import type { EstateView } from "../src/contract.js";
import { MAX_SEALED_BYTES, NOTE_MAGIC, loadNotesKey, noteAad, openNote, openReleasedNote, pruneNotes, sealedNoteShapeOk, sha256, uploadNote, type NoteContext, type NoteDeps, type NotesKey } from "../src/notes.js";
import { Store } from "../src/store.js";

const subtle = webcrypto.subtle;
const P256 = { name: "ECDH", namedCurve: "P-256" } as const;
const NET = "ccd:4221332d34e1694168c2a0c0b3fd0f27";
const ESTATE = { index: 7001n, subindex: 0n };
const addr = (n: number) => AccountAddress.fromBuffer(new Uint8Array(32).fill(n).buffer);
const OWNER = addr(1), HEIR = addr(5), OTHER = addr(6);
const COMMIT = new Uint8Array(32).fill(9);
const ctx: NoteContext = { network: NET, index: ESTATE.index, subindex: ESTATE.subindex, commitment: COMMIT };

const newKeyB64 = () => generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ type: "pkcs8", format: "der" }).toString("base64");

/** Test sealer following the documented format (the browser's sealer is cross-checked in apps/web). */
async function seal(key: NotesKey, text: string, c: NoteContext): Promise<Uint8Array> {
  const eph = (await subtle.generateKey(P256, true, ["deriveBits"])) as webcrypto.CryptoKeyPair;
  const ephRaw = new Uint8Array(await subtle.exportKey("raw", eph.publicKey));
  const exec = await subtle.importKey("raw", key.publicRaw, P256, false, []);
  const shared = await subtle.deriveBits({ name: "ECDH", public: exec }, eph.privateKey, 256);
  const base = await subtle.importKey("raw", shared, "HKDF", false, ["deriveKey"]);
  const aes = await subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: Buffer.concat([ephRaw, key.publicRaw]), info: Buffer.from("balcon:note:v1") }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt"]);
  const nonce = webcrypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await subtle.encrypt({ name: "AES-GCM", iv: nonce, additionalData: noteAad(c) }, aes, Buffer.from(text)));
  return new Uint8Array(Buffer.concat([NOTE_MAGIC, ephRaw, nonce, ct]));
}

describe("notes key", () => {
  it("loads a P-256 PKCS#8 key and gives its uncompressed public key", async () => {
    const k = await loadNotesKey(newKeyB64());
    expect(k.publicRaw.length).toBe(65);
    expect(k.publicRaw[0]).toBe(4);
    expect(k.privateKey.extractable).toBe(false);
  });
  it("refuses other key types", async () => {
    const ed = generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "der" }).toString("base64");
    await expect(loadNotesKey(ed)).rejects.toThrow(/P-256/);
    const p384 = generateKeyPairSync("ec", { namedCurve: "P-384" }).privateKey.export({ type: "pkcs8", format: "der" }).toString("base64");
    await expect(loadNotesKey(p384)).rejects.toThrow(/P-256/);
  });
});

describe("open", () => {
  it("opens a note sealed for its place, and refuses any other place or a changed byte", async () => {
    const k = await loadNotesKey(newKeyB64());
    const s = await seal(k, "Gold is in the bank box in Uyo; my brother has the key.", ctx);
    expect(await openNote(k, s, ctx)).toBe("Gold is in the bank box in Uyo; my brother has the key.");
    await expect(openNote(k, s, { ...ctx, index: 7002n })).rejects.toThrow();
    await expect(openNote(k, s, { ...ctx, subindex: 1n })).rejects.toThrow();
    await expect(openNote(k, s, { ...ctx, network: "ccd:other" })).rejects.toThrow();
    await expect(openNote(k, s, { ...ctx, commitment: new Uint8Array(32).fill(8) })).rejects.toThrow();
    const flipped = s.slice();
    flipped[flipped.length - 1]! ^= 1;
    await expect(openNote(k, flipped, ctx)).rejects.toThrow();
    await expect(openNote(await loadNotesKey(newKeyB64()), s, ctx)).rejects.toThrow();
  });

  it("checks the shape: magic, uncompressed key, size limits", () => {
    expect(sealedNoteShapeOk(new Uint8Array(100))).toBe(false);
    const ok = new Uint8Array(8 + 65 + 12 + 16);
    ok.set(NOTE_MAGIC);
    ok[8] = 4;
    expect(sealedNoteShapeOk(ok)).toBe(true);
    const big = new Uint8Array(MAX_SEALED_BYTES + 1);
    big.set(NOTE_MAGIC);
    big[8] = 4;
    expect(sealedNoteShapeOk(big)).toBe(false);
  });
});

function view(over: Partial<EstateView["items"][number]> = {}): EstateView {
  return {
    owner: OWNER, executor: addr(2), checkinIntervalMs: 1n, challengePeriodMs: 1n, lastCheckin: new Date(0), status: { kind: "Challenge", since: new Date(0) },
    items: [{ id: 0, kind: "OffChain", amountMicroCcd: 0n, nomineeCommitment: COMMIT, sealedHash: new Uint8Array(32), attestation: { heir: HEIR, proofAnchor: new Uint8Array(32), at: new Date(0) }, released: true, ...over }],
    heartbeatKey: undefined, heartbeatNonce: 0n, heartbeatStreak: 0, maxHeartbeatStreak: 2,
  };
}

describe("openReleasedNote", () => {
  it("opens only a released item's note, for the heir it was released to, if the stored bytes match the chain", async () => {
    const key = await loadNotesKey(newKeyB64());
    const sealed = await seal(key, "Fake demo note", ctx);
    const h = sha256(sealed);
    const store = new Map([[Buffer.from(h).toString("hex"), sealed]]);
    const deps = (v: EstateView, notes = store) => ({ network: NET, key, readEstate: async () => v, getNote: (_e: unknown, x: Uint8Array) => notes.get(Buffer.from(x).toString("hex")) });

    expect(await openReleasedNote(deps(view({ sealedHash: h })), ESTATE, 0, HEIR)).toEqual({ ok: true, text: "Fake demo note" });
    expect(await openReleasedNote(deps(view({ sealedHash: h, released: false })), ESTATE, 0, HEIR)).toEqual({ ok: false, reason: "not-released" });
    expect(await openReleasedNote(deps(view({ sealedHash: h })), ESTATE, 0, OTHER)).toEqual({ ok: false, reason: "not-your-item" });
    expect(await openReleasedNote(deps(view({ sealedHash: h, attestation: undefined })), ESTATE, 0, HEIR)).toEqual({ ok: false, reason: "not-your-item" });
    expect(await openReleasedNote(deps(view({ sealedHash: h })), ESTATE, 3, HEIR)).toEqual({ ok: false, reason: "item-not-found" });
    expect(await openReleasedNote(deps(view()), ESTATE, 0, HEIR)).toEqual({ ok: false, reason: "no-note" });
    expect(await openReleasedNote(deps(view({ sealedHash: h }), new Map()), ESTATE, 0, HEIR)).toEqual({ ok: false, reason: "note-missing" });
    const swapped = new Map([[Buffer.from(h).toString("hex"), await seal(key, "Other", ctx)]]);
    expect(await openReleasedNote(deps(view({ sealedHash: h }), swapped), ESTATE, 0, HEIR)).toEqual({ ok: false, reason: "note-altered" });
  });
});

describe("upload", () => {
  const sealedB64 = async () => Buffer.from(await seal(await loadNotesKey(newKeyB64()), "x", ctx)).toString("base64");
  const deps = (over: Partial<NoteDeps> = {}) => {
    const put: Uint8Array[] = [];
    const d: NoteDeps = {
      estateOwner: async () => OWNER,
      setupPaid: () => true,
      knowsCommitment: (_e, c) => Buffer.from(c).equals(Buffer.from(COMMIT)),
      putNote: (_e, h) => void put.push(h),
      limit: () => true,
      ...over,
    };
    return { d, put };
  };
  const body = async () => ({ commitmentHex: Buffer.from(COMMIT).toString("hex"), sealedBase64: await sealedB64() });

  it("stores the sealed bytes for the logged-in owner and returns their hash", async () => {
    const { d, put } = deps();
    const b = await body();
    const r = await uploadNote(d, AccountAddress.toBase58(OWNER), ESTATE, b);
    expect(r).toEqual({ ok: true, sealedHashHex: Buffer.from(sha256(Buffer.from(b.sealedBase64, "base64"))).toString("hex") });
    expect(put).toHaveLength(1);
  });

  it("refuses everyone else and anything malformed", async () => {
    const b = await body();
    const o = AccountAddress.toBase58(OWNER);
    expect(await uploadNote(deps().d, undefined, ESTATE, b)).toEqual({ ok: false, reason: "not-logged-in" });
    expect(await uploadNote(deps({ estateOwner: async () => undefined }).d, o, ESTATE, b)).toEqual({ ok: false, reason: "not-a-balcon-estate" });
    expect(await uploadNote(deps().d, AccountAddress.toBase58(OTHER), ESTATE, b)).toEqual({ ok: false, reason: "not-owner" });
    expect(await uploadNote(deps({ setupPaid: () => false }).d, o, ESTATE, b)).toEqual({ ok: false, reason: "setup-not-paid" });
    expect(await uploadNote(deps().d, o, ESTATE, { ...b, commitmentHex: "08".repeat(32) })).toEqual({ ok: false, reason: "unknown-commitment" });
    expect(await uploadNote(deps().d, o, ESTATE, { ...b, sealedBase64: Buffer.from("not a note").toString("base64") })).toEqual({ ok: false, reason: "bad-note" });
    expect(await uploadNote(deps().d, o, ESTATE, { ...b, sealedBase64: b.sealedBase64 + "!" })).toEqual({ ok: false, reason: "bad-note" });
    expect(await uploadNote(deps({ limit: () => false }).d, o, ESTATE, b)).toEqual({ ok: false, reason: "rate-limited" });
  });
});

describe("storage and pruning", () => {
  it("keeps notes the chain refers to and deletes week-old drafts it does not", async () => {
    const store = new Store(":memory:");
    const used = new Uint8Array(32).fill(1), draft = new Uint8Array(32).fill(2), fresh = new Uint8Array(32).fill(3);
    const day = 24 * 3_600_000;
    store.putNote(ESTATE, used, COMMIT, new Uint8Array([1]), 0);
    store.putNote(ESTATE, draft, COMMIT, new Uint8Array([2]), 0);
    store.putNote(ESTATE, fresh, COMMIT, new Uint8Array([3]), 7 * day);
    expect(Array.from(store.getNote(ESTATE, used)!)).toEqual([1]);
    const n = await pruneNotes({ notesBefore: (t) => store.notesBefore(t), deleteNote: (e, h) => store.deleteNote(e, h), readEstate: async () => view({ sealedHash: used }) }, 7 * day + 1);
    expect(n).toBe(1);
    expect(store.getNote(ESTATE, used)).toBeDefined();
    expect(store.getNote(ESTATE, draft)).toBeUndefined();
    expect(store.getNote(ESTATE, fresh)).toBeDefined();
    store.close();
  });
});
