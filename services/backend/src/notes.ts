/**
 * Sealed notes, server side. The browser seals each note to the executor's
 * public notes key (same format as apps/web/src/notes/seal.ts); the backend
 * stores the sealed bytes and can open a note only through openReleasedNote,
 * which first checks on-chain that the item is released to the asking heir
 * and that the stored note matches the item's sealed_hash.
 *
 * Honest limit: the droplet holds BALCON_NOTES_KEY, so it could technically
 * decrypt any stored note. "Only after release" is enforced here in code,
 * not by cryptography.
 */
import { createHash, createPrivateKey, createPublicKey, webcrypto } from "node:crypto";
import { AccountAddress } from "@concordium/web-sdk";
import { z } from "zod";
import type { EstateRef } from "./claims.js";
import type { EstateView } from "./contract.js";

export const NOTE_MAGIC = Buffer.from("BALCONN1");
const NOTE_INFO = Buffer.from("balcon:note:v1");
export const MAX_NOTE_CHARS = 2000;
/** Header, ephemeral key, nonce, tag, and at most 4 UTF-8 bytes per character. */
export const MAX_SEALED_BYTES = 8 + 65 + 12 + 16 + 4 * MAX_NOTE_CHARS;
const MIN_SEALED_BYTES = 8 + 65 + 12 + 16;
const P256 = { name: "ECDH", namedCurve: "P-256" } as const;
const subtle = webcrypto.subtle;

export interface NoteContext {
  network: string;
  index: bigint;
  subindex: bigint;
  commitment: Uint8Array;
}

export function noteAad(ctx: NoteContext): Buffer {
  const net = Buffer.from(ctx.network, "utf8");
  if (net.length > 255) throw new Error("network name too long");
  if (ctx.commitment.length !== 32) throw new Error("commitment must be 32 bytes");
  const nums = Buffer.alloc(16);
  nums.writeBigUInt64LE(ctx.index, 0);
  nums.writeBigUInt64LE(ctx.subindex, 8);
  return Buffer.concat([NOTE_MAGIC, Buffer.from([net.length]), net, nums, Buffer.from(ctx.commitment)]);
}

/** Checks the layout of a sealed note without opening it. */
export function sealedNoteShapeOk(sealed: Uint8Array): boolean {
  const b = Buffer.from(sealed);
  return b.length >= MIN_SEALED_BYTES && b.length <= MAX_SEALED_BYTES && b.subarray(0, 8).equals(NOTE_MAGIC) && b[8] === 4;
}

export const sha256 = (b: Uint8Array) => new Uint8Array(createHash("sha256").update(b).digest());

/** The executor's notes key pair, from BALCON_NOTES_KEY (PKCS#8 DER, base64). */
export interface NotesKey {
  privateKey: webcrypto.CryptoKey;
  /** Uncompressed P-256 public key, 65 bytes. */
  publicRaw: Uint8Array;
}

export async function loadNotesKey(pkcs8Base64: string): Promise<NotesKey> {
  const der = Buffer.from(pkcs8Base64, "base64");
  const priv = createPrivateKey({ key: der, format: "der", type: "pkcs8" });
  if (priv.asymmetricKeyType !== "ec" || priv.asymmetricKeyDetails?.namedCurve !== "prime256v1") throw new Error("BALCON_NOTES_KEY must be a P-256 key");
  // Only the public half is ever turned into bytes.
  const publicKey = createPublicKey(priv).toCryptoKey(P256, true, []);
  const publicRaw = new Uint8Array(await subtle.exportKey("raw", publicKey));
  const privateKey = await subtle.importKey("pkcs8", der, P256, false, ["deriveBits"]);
  return { privateKey, publicRaw };
}

/** Opens a sealed note. Throws if the note was altered or sealed for another place. */
export async function openNote(key: NotesKey, sealed: Uint8Array, ctx: NoteContext): Promise<string> {
  if (!sealedNoteShapeOk(sealed)) throw new Error("bad-note");
  const b = Buffer.from(sealed);
  const ephemeralRaw = b.subarray(8, 73);
  const nonce = b.subarray(73, 85);
  const ct = b.subarray(85);
  const ephemeral = await subtle.importKey("raw", ephemeralRaw, P256, false, []);
  const shared = await subtle.deriveBits({ name: "ECDH", public: ephemeral }, key.privateKey, 256);
  const base = await subtle.importKey("raw", shared, "HKDF", false, ["deriveKey"]);
  const aes = await subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: Buffer.concat([ephemeralRaw, Buffer.from(key.publicRaw)]), info: NOTE_INFO },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["decrypt"],
  );
  const plain = await subtle.decrypt({ name: "AES-GCM", iv: nonce, additionalData: noteAad(ctx) }, aes, ct);
  return new TextDecoder("utf-8", { fatal: true }).decode(plain);
}

/* Upload: the logged-in owner stores a sealed note for one of their heirs' commitments. */

export const NoteBody = z
  .object({ commitmentHex: z.string().regex(/^[0-9a-f]{64}$/), sealedBase64: z.string().max(Math.ceil(MAX_SEALED_BYTES / 3) * 4 + 4) })
  .strict();

export type NoteRefusal = "not-logged-in" | "not-a-balcon-estate" | "not-owner" | "year-lapsed" | "unknown-commitment" | "bad-note" | "rate-limited";

export interface NoteDeps {
  estateOwner(estate: EstateRef): Promise<AccountAddress.Type | undefined>;
  /** True while the owner account's paid year runs. */
  yearActive(owner: AccountAddress.Type): boolean;
  /** True if this backend drew the salt for this commitment on this estate. */
  knowsCommitment(estate: EstateRef, commitment: Uint8Array): boolean;
  putNote(estate: EstateRef, sealedHash: Uint8Array, commitment: Uint8Array, sealed: Uint8Array): void;
  limit(key: string): boolean;
}

export async function uploadNote(
  deps: NoteDeps,
  sessionAccount: string | undefined,
  estate: EstateRef,
  body: z.infer<typeof NoteBody>,
): Promise<{ ok: true; sealedHashHex: string } | { ok: false; reason: NoteRefusal }> {
  if (!sessionAccount) return { ok: false, reason: "not-logged-in" };
  const owner = await deps.estateOwner(estate);
  if (!owner) return { ok: false, reason: "not-a-balcon-estate" };
  if (!AccountAddress.equals(owner, AccountAddress.fromBase58(sessionAccount))) return { ok: false, reason: "not-owner" };
  if (!deps.yearActive(owner)) return { ok: false, reason: "year-lapsed" };
  const commitment = new Uint8Array(Buffer.from(body.commitmentHex, "hex"));
  if (!deps.knowsCommitment(estate, commitment)) return { ok: false, reason: "unknown-commitment" };
  const sealed = new Uint8Array(Buffer.from(body.sealedBase64, "base64"));
  if (Buffer.from(sealed).toString("base64") !== body.sealedBase64 || !sealedNoteShapeOk(sealed)) return { ok: false, reason: "bad-note" };
  if (!deps.limit(`note:${sessionAccount}`)) return { ok: false, reason: "rate-limited" };
  const hash = sha256(sealed);
  deps.putNote(estate, hash, commitment, sealed);
  return { ok: true, sealedHashHex: Buffer.from(hash).toString("hex") };
}

/**
 * Deletes stored notes older than a week that no item on-chain refers to
 * (drafts the owner never saved). Notes an item refers to are kept.
 */
export async function pruneNotes(
  deps: { notesBefore(before: number): { estate: EstateRef; sealedHash: Uint8Array }[]; deleteNote(estate: EstateRef, h: Uint8Array): void; readEstate(e: EstateRef): Promise<EstateView> },
  now: number,
): Promise<number> {
  const views = new Map<string, EstateView>();
  let deleted = 0;
  for (const { estate, sealedHash } of deps.notesBefore(now - 7 * 24 * 3_600_000)) {
    const k = `${estate.index},${estate.subindex}`;
    if (!views.has(k)) views.set(k, await deps.readEstate(estate));
    const used = views.get(k)!.items.some((i) => Buffer.from(i.sealedHash).equals(Buffer.from(sealedHash)));
    if (!used) {
      deps.deleteNote(estate, sealedHash);
      deleted++;
    }
  }
  return deleted;
}

/* Opening after release: the only path from sealed bytes to plaintext. */

export type OpenRefusal = "item-not-found" | "not-released" | "not-your-item" | "no-note" | "note-missing" | "note-altered";

export interface OpenDeps {
  network: string;
  readEstate(estate: EstateRef): Promise<EstateView>;
  getNote(estate: EstateRef, sealedHash: Uint8Array): Uint8Array | undefined;
  key: NotesKey;
}

export const NO_SEALED_NOTE = new Uint8Array(32);

/**
 * Opens an item's note for the heir it was released to. Reads the chain
 * fresh: the item must be released and attested to `heir`, and the stored
 * bytes must hash to the item's on-chain sealed_hash.
 */
export async function openReleasedNote(
  deps: OpenDeps,
  estate: EstateRef,
  itemId: number,
  heir: AccountAddress.Type,
): Promise<{ ok: true; text: string } | { ok: false; reason: OpenRefusal }> {
  const view = await deps.readEstate(estate);
  const item = view.items.find((i) => i.id === itemId);
  if (!item) return { ok: false, reason: "item-not-found" };
  if (!item.released) return { ok: false, reason: "not-released" };
  if (!item.attestation || !AccountAddress.equals(item.attestation.heir, heir)) return { ok: false, reason: "not-your-item" };
  if (Buffer.from(item.sealedHash).equals(Buffer.from(NO_SEALED_NOTE))) return { ok: false, reason: "no-note" };
  const sealed = deps.getNote(estate, item.sealedHash);
  if (!sealed) return { ok: false, reason: "note-missing" };
  if (!Buffer.from(sha256(sealed)).equals(Buffer.from(item.sealedHash))) return { ok: false, reason: "note-altered" };
  const text = await openNote(deps.key, sealed, { network: deps.network, index: estate.index, subindex: estate.subindex, commitment: item.nomineeCommitment });
  return { ok: true, text };
}
