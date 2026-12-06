/**
 * Sealed notes: each valuable's note is encrypted in the browser to the
 * executor's public notes key, so plaintext never reaches the server while
 * the owner writes. Only SHA-256 of the sealed note goes on-chain.
 *
 * Format: "BALCONN1" | ephemeral P-256 public key (65, uncompressed) | nonce (12) | AES-256-GCM ciphertext and tag.
 * Key: ECDH(ephemeral, executor) -> HKDF-SHA256(salt = ephemeral pub | executor pub, info = "balcon:note:v1").
 * Additional data binds the note to its place: magic | network length (1) | network (CAIP-2)
 * | contract index (u64 LE) | subindex (u64 LE) | nominee commitment (32).
 * Same format as services/backend/src/notes.ts; spec/sealed-note-vector.json checks both.
 */
export const NOTE_MAGIC = new TextEncoder().encode("BALCONN1");
export const NOTE_INFO = new TextEncoder().encode("balcon:note:v1");
export const MAX_NOTE_CHARS = 2000;
const P256 = { name: "ECDH", namedCurve: "P-256" } as const;

export interface NoteContext {
  network: string;
  index: bigint;
  subindex: bigint;
  commitment: Uint8Array;
}

export const fromHex = (h: string): Uint8Array<ArrayBuffer> => new Uint8Array((h.match(/../g) ?? []).map((b) => parseInt(b, 16)));
export const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

export function noteAad(ctx: NoteContext): Uint8Array<ArrayBuffer> {
  const net = new TextEncoder().encode(ctx.network);
  if (net.length > 255) throw new Error("network name too long");
  if (ctx.commitment.length !== 32) throw new Error("commitment must be 32 bytes");
  const out = new Uint8Array(NOTE_MAGIC.length + 1 + net.length + 16 + 32);
  let o = 0;
  out.set(NOTE_MAGIC, o);
  o += NOTE_MAGIC.length;
  out[o++] = net.length;
  out.set(net, o);
  o += net.length;
  const dv = new DataView(out.buffer);
  dv.setBigUint64(o, ctx.index, true);
  dv.setBigUint64(o + 8, ctx.subindex, true);
  out.set(ctx.commitment, o + 16);
  return out;
}

async function aesKey(subtle: SubtleCrypto, privateKey: CryptoKey, publicKey: CryptoKey, ephemeralRaw: Uint8Array, executorRaw: Uint8Array, usage: KeyUsage) {
  const shared = await subtle.deriveBits({ name: "ECDH", public: publicKey }, privateKey, 256);
  const base = await subtle.importKey("raw", shared, "HKDF", false, ["deriveKey"]);
  const salt = new Uint8Array(ephemeralRaw.length + executorRaw.length);
  salt.set(ephemeralRaw, 0);
  salt.set(executorRaw, ephemeralRaw.length);
  return subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt, info: NOTE_INFO }, base, { name: "AES-GCM", length: 256 }, false, [usage]);
}

/** Seals a note. `fixed` is for test vectors only; normally a fresh ephemeral key and nonce are drawn. */
export async function sealNote(
  plaintext: string,
  executorPublicKeyHex: string,
  ctx: NoteContext,
  fixed?: { ephemeral: CryptoKeyPair; nonce: Uint8Array<ArrayBuffer> },
  subtle: SubtleCrypto = crypto.subtle,
): Promise<{ sealed: Uint8Array<ArrayBuffer>; hashHex: string }> {
  if ([...plaintext].length > MAX_NOTE_CHARS) throw new Error("note-too-long");
  const executorRaw = fromHex(executorPublicKeyHex);
  if (executorRaw.length !== 65 || executorRaw[0] !== 4) throw new Error("bad executor notes key");
  const executor = await subtle.importKey("raw", executorRaw, P256, false, []);
  const ephemeral = fixed?.ephemeral ?? ((await subtle.generateKey(P256, false, ["deriveBits"])) as CryptoKeyPair);
  const ephemeralRaw = new Uint8Array(await subtle.exportKey("raw", ephemeral.publicKey));
  const nonce = fixed?.nonce ?? crypto.getRandomValues(new Uint8Array(12));
  const key = await aesKey(subtle, ephemeral.privateKey, executor, ephemeralRaw, executorRaw, "encrypt");
  const ct = new Uint8Array(await subtle.encrypt({ name: "AES-GCM", iv: nonce, additionalData: noteAad(ctx) }, key, new TextEncoder().encode(plaintext)));
  const sealed = new Uint8Array(NOTE_MAGIC.length + 65 + 12 + ct.length);
  sealed.set(NOTE_MAGIC, 0);
  sealed.set(ephemeralRaw, 8);
  sealed.set(nonce, 73);
  sealed.set(ct, 85);
  return { sealed, hashHex: toHex(new Uint8Array(await subtle.digest("SHA-256", sealed))) };
}

/** Why a note looks like it holds a secret, or null. Balcon never stores seed phrases or keys. */
export type SecretReason = "seed-words" | "hex-key" | "extended-key" | "wif-key" | "long-base58" | "secret-words";

export function looksSecret(text: string): SecretReason | null {
  // Saying where a seed phrase or key is kept is fine; writing one out after a label is not.
  if (/\b(seed|recovery)\s+(phrase|words?)\s*[:=]|\bmnemonic\s*[:=]|\b(private|secret|signing)\s+key\s*[:=]|\b(password|passcode|pin)\s*[:=]/i.test(text)) return "secret-words";
  if (/\b(?:0x)?[0-9a-fA-F]{64}\b/.test(text)) return "hex-key";
  if (/\b[xyzt]prv[1-9A-HJ-NP-Za-km-z]{100,}/.test(text)) return "extended-key";
  // Bitcoin-style WIF keys are 51 or 52 characters; Concordium addresses are 50, so they pass.
  if (/\b5[HJK][1-9A-HJ-NP-Za-km-z]{49}\b|\b[KL][1-9A-HJ-NP-Za-km-z]{51}\b/.test(text)) return "wif-key";
  if (/[1-9A-HJ-NP-Za-km-z]{80,}/.test(text)) return "long-base58";
  // 12 or more short lowercase words in a row, with nothing else between them: how seed phrases look.
  let run = 0;
  for (const w of text.split(/\s+/)) {
    run = /^[a-z]{3,8}$/.test(w) ? run + 1 : 0;
    if (run >= 12) return "seed-words";
  }
  return null;
}
