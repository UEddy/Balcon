/**
 * Salt escrow for the owner's backup executor. A heir's commitment on-chain is
 * a hash over a salt only the executor's backend holds; without the salt no
 * one can check a heir's proof. So that a backup executor can really take
 * Balcon's place, Balcon seals each salt of an estate to the backup's own
 * backend (its public notes key, a P-256 key every Balcon backend has) and
 * hands over the sealed file. The file holds no salt in the clear: only the
 * backup's notes key opens it, and each sealed salt is bound to the network,
 * the estate, its commitment and its attribute, so it cannot be moved to
 * another estate or heir. The backup's backend then checks that it really is
 * the estate's executor or backup before it stores anything.
 *
 * Same construction as a sealed note (notes.ts): ECDH on P-256 with a fresh
 * ephemeral key, HKDF-SHA-256, AES-256-GCM.
 */
import { webcrypto } from "node:crypto";
import { AccountAddress, verifyMessageSignature, type AccountInfo, type AccountTransactionSignature } from "@concordium/web-sdk";
import { z } from "zod";
import type { EstateRef } from "./claims.js";
import { COMMITTED_ATTRIBUTES, type CommittedAttribute } from "./commitment.js";
import type { NotesKey } from "./notes.js";

export const ESCROW_MAGIC = Buffer.from("BALCONS1");
const ESCROW_INFO = Buffer.from("balcon:salt-escrow:v1");
const P256 = { name: "ECDH", namedCurve: "P-256" } as const;
const subtle = webcrypto.subtle;
/** Magic, ephemeral key, nonce, the 32-byte salt and the GCM tag. */
export const SEALED_SALT_BYTES = 8 + 65 + 12 + 32 + 16;

export interface SaltContext {
  network: string;
  estate: EstateRef;
  commitment: Uint8Array;
  attribute: CommittedAttribute;
}

export function saltAad(ctx: SaltContext): Buffer {
  const net = Buffer.from(ctx.network, "utf8");
  const attr = Buffer.from(ctx.attribute, "utf8");
  if (net.length > 255 || attr.length > 255) throw new Error("name too long");
  if (ctx.commitment.length !== 32) throw new Error("commitment must be 32 bytes");
  const nums = Buffer.alloc(16);
  nums.writeBigUInt64LE(ctx.estate.index, 0);
  nums.writeBigUInt64LE(ctx.estate.subindex, 8);
  return Buffer.concat([ESCROW_MAGIC, Buffer.from([net.length]), net, nums, Buffer.from(ctx.commitment), Buffer.from([attr.length]), attr]);
}

async function aesKey(shared: ArrayBuffer, ephemeralRaw: Uint8Array, recipientRaw: Uint8Array, use: "encrypt" | "decrypt") {
  const base = await subtle.importKey("raw", shared, "HKDF", false, ["deriveKey"]);
  return subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: Buffer.concat([Buffer.from(ephemeralRaw), Buffer.from(recipientRaw)]), info: ESCROW_INFO },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    [use],
  );
}

/** Seals one salt to the backup's public notes key (uncompressed P-256, 65 bytes). */
export async function sealSalt(recipientRaw: Uint8Array, salt: Uint8Array, ctx: SaltContext): Promise<Uint8Array> {
  if (salt.length !== 32) throw new Error("salt must be 32 bytes");
  if (recipientRaw.length !== 65 || recipientRaw[0] !== 4) throw new Error("recipient must be an uncompressed P-256 public key");
  const recipient = await subtle.importKey("raw", recipientRaw, P256, false, []);
  const eph = (await subtle.generateKey(P256, true, ["deriveBits"])) as webcrypto.CryptoKeyPair;
  const ephemeralRaw = new Uint8Array(await subtle.exportKey("raw", eph.publicKey));
  const shared = await subtle.deriveBits({ name: "ECDH", public: recipient }, eph.privateKey, 256);
  const key = await aesKey(shared, ephemeralRaw, recipientRaw, "encrypt");
  const nonce = webcrypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await subtle.encrypt({ name: "AES-GCM", iv: nonce, additionalData: saltAad(ctx) }, key, salt));
  return new Uint8Array(Buffer.concat([ESCROW_MAGIC, ephemeralRaw, nonce, ct]));
}

/** Opens one sealed salt with this backend's notes key. Throws if it was altered or sealed for another estate, heir or backend. */
export async function openSalt(key: NotesKey, sealed: Uint8Array, ctx: SaltContext): Promise<Uint8Array> {
  const b = Buffer.from(sealed);
  if (b.length !== SEALED_SALT_BYTES || !b.subarray(0, 8).equals(ESCROW_MAGIC) || b[8] !== 4) throw new Error("bad sealed salt");
  const ephemeralRaw = b.subarray(8, 73);
  const ephemeral = await subtle.importKey("raw", ephemeralRaw, P256, false, []);
  const shared = await subtle.deriveBits({ name: "ECDH", public: ephemeral }, key.privateKey, 256);
  const aes = await aesKey(shared, ephemeralRaw, key.publicRaw, "decrypt");
  return new Uint8Array(await subtle.decrypt({ name: "AES-GCM", iv: b.subarray(73, 85), additionalData: saltAad(ctx) }, aes, b.subarray(85)));
}

/**
 * What the backup's backend signs with its account key to prove, before any
 * salt is sealed to it, that it holds the key of the account named as backup
 * on-chain and that the notes key it gives is its own. The nonce is fresh per
 * request, so an old answer cannot be replayed.
 */
export function keyProofMessage(network: string, notesPublicKeyHex: string, nonceHex: string): string {
  return `balcon-salt-escrow:v1:${network}:${notesPublicKeyHex}:${nonceHex}`;
}

export const KeyProof = z
  .object({
    executor: z.string().min(1).max(64),
    notesPublicKeyHex: z.string().regex(/^04[0-9a-f]{128}$/),
    signature: z.record(z.string(), z.record(z.string(), z.string().regex(/^[0-9a-f]{128}$/))),
  })
  .strict();
export type KeyProof = z.infer<typeof KeyProof>;

/**
 * Checks a key proof against the on-chain keys of the estate's backup
 * executor: the backend that answered holds that account's key and vouches
 * for the notes key the salts will be sealed to. Returns that notes key.
 */
export async function checkKeyProof(
  proof: KeyProof,
  network: string,
  nonceHex: string,
  backup: Pick<AccountInfo, "accountThreshold" | "accountCredentials" | "accountAddress">,
): Promise<Uint8Array> {
  if (proof.executor !== AccountAddress.toBase58(backup.accountAddress)) throw new Error("that backend does not sign as this estate's backup executor");
  const message = keyProofMessage(network, proof.notesPublicKeyHex, nonceHex);
  const ok = await verifyMessageSignature(message, proof.signature as unknown as AccountTransactionSignature, backup).catch(() => false);
  if (!ok) throw new Error("the key proof is not signed by the backup executor's account key");
  return new Uint8Array(Buffer.from(proof.notesPublicKeyHex, "hex"));
}

export const EscrowFile = z
  .object({
    format: z.literal("balcon-salt-escrow-v1"),
    network: z.string().min(1).max(255),
    estate: z.object({ index: z.string().regex(/^\d{1,20}$/), subindex: z.string().regex(/^\d{1,20}$/) }).strict(),
    recipient: z.string().regex(/^04[0-9a-f]{128}$/),
    entries: z
      .array(
        z
          .object({
            commitment: z.string().regex(/^[0-9a-f]{64}$/),
            attribute: z.enum(COMMITTED_ATTRIBUTES),
            sealed: z.string().regex(/^[A-Za-z0-9+/]+={0,2}$/).max(200),
          })
          .strict(),
      )
      .max(64),
  })
  .strict();
export type EscrowFile = z.infer<typeof EscrowFile>;

const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");

/** Seals every salt this backend holds for one estate. */
export async function sealEstate(
  secrets: { commitment: Uint8Array; salt: Uint8Array; attribute: CommittedAttribute }[],
  estate: EstateRef,
  network: string,
  recipientRaw: Uint8Array,
): Promise<EscrowFile> {
  const entries = [];
  for (const s of secrets) {
    const sealed = await sealSalt(recipientRaw, s.salt, { network, estate, commitment: s.commitment, attribute: s.attribute });
    entries.push({ commitment: hex(s.commitment), attribute: s.attribute, sealed: Buffer.from(sealed).toString("base64") });
  }
  return { format: "balcon-salt-escrow-v1", network, estate: { index: String(estate.index), subindex: String(estate.subindex) }, recipient: hex(recipientRaw), entries };
}

export type ImportRefusal = "wrong-network" | "not-for-this-backend" | "not-a-balcon-estate" | "not-executor-or-backup" | "bad-sealed-salt";

export interface ImportDeps {
  network: string;
  key: NotesKey;
  /** This backend's executor account, base58. */
  executor: string;
  isBalconEstate(estate: EstateRef): Promise<boolean>;
  /** The estate's executor and backup executor on-chain, base58. */
  roles(estate: EstateRef): Promise<{ executor: string; backup: string | null }>;
  put(estate: EstateRef, commitment: Uint8Array, salt: Uint8Array, attribute: CommittedAttribute): void;
}

/**
 * Opens an escrow file on the backup's backend and stores the salts, only if
 * this backend is the estate's backup or executor on-chain and every salt
 * opens. Nothing is stored unless all of them do.
 */
export async function importEscrow(d: ImportDeps, file: EscrowFile): Promise<{ ok: true; estate: EstateRef; stored: number } | { ok: false; reason: ImportRefusal }> {
  if (file.network !== d.network) return { ok: false, reason: "wrong-network" };
  if (file.recipient !== hex(d.key.publicRaw)) return { ok: false, reason: "not-for-this-backend" };
  const estate = { index: BigInt(file.estate.index), subindex: BigInt(file.estate.subindex) };
  if (!(await d.isBalconEstate(estate))) return { ok: false, reason: "not-a-balcon-estate" };
  const roles = await d.roles(estate);
  if (roles.backup !== d.executor && roles.executor !== d.executor) return { ok: false, reason: "not-executor-or-backup" };
  const opened = [];
  for (const e of file.entries) {
    const commitment = new Uint8Array(Buffer.from(e.commitment, "hex"));
    try {
      const salt = await openSalt(d.key, new Uint8Array(Buffer.from(e.sealed, "base64")), { network: file.network, estate, commitment, attribute: e.attribute });
      opened.push({ commitment, salt, attribute: e.attribute });
    } catch {
      return { ok: false, reason: "bad-sealed-salt" };
    }
  }
  for (const o of opened) d.put(estate, o.commitment, o.salt, o.attribute);
  return { ok: true, estate, stored: opened.length };
}
