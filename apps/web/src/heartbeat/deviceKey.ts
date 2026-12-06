/**
 * The heartbeat device key: WebCrypto Ed25519, generated non-extractable, one
 * per estate, stored in IndexedDB under network plus contract index and
 * subindex. The private key never leaves the browser's key store and is never
 * exported; the server never holds it. There is no JS fallback: a browser
 * without WebCrypto Ed25519 checks in with the wallet instead.
 */
import type { EstateRef } from "../estate/flows";

export type Network = "testnet";

/** Where key pairs are kept. IndexedDB in the browser; a Map in tests. */
export interface KeyStore {
  get(id: string): Promise<CryptoKeyPair | undefined>;
  put(id: string, pair: CryptoKeyPair): Promise<void>;
  delete(id: string): Promise<void>;
}

export const keyId = (network: Network, estate: EstateRef) => `${network}:${estate.index}:${estate.subindex}`;

const ED25519 = { name: "Ed25519" } as const;

/** True if this browser can generate and use a non-extractable Ed25519 key. */
export async function ed25519Supported(subtle: SubtleCrypto = crypto.subtle): Promise<boolean> {
  try {
    const pair = (await subtle.generateKey(ED25519, false, ["sign", "verify"])) as CryptoKeyPair;
    const sig = await subtle.sign(ED25519, pair.privateKey, new Uint8Array([1]));
    return pair.privateKey.extractable === false && sig.byteLength === 64;
  } catch {
    return false;
  }
}

export async function publicKeyHex(pair: CryptoKeyPair, subtle: SubtleCrypto = crypto.subtle): Promise<string> {
  // Public keys are always exportable; the private key is not.
  const raw = new Uint8Array(await subtle.exportKey("raw", pair.publicKey));
  return Array.from(raw, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The key pair for this estate on this device, created if there is none. */
export async function getOrCreateKey(store: KeyStore, network: Network, estate: EstateRef, subtle: SubtleCrypto = crypto.subtle): Promise<CryptoKeyPair> {
  const id = keyId(network, estate);
  const existing = await store.get(id);
  if (existing) return existing;
  const pair = (await subtle.generateKey(ED25519, false, ["sign", "verify"])) as CryptoKeyPair;
  if (pair.privateKey.extractable) throw new Error("device key must not be extractable");
  await store.put(id, pair);
  return pair;
}

/** Where a key waits while its estate is being created: the estate's number is not known until init finalizes. */
export const pendingKeyId = (network: Network, account: string) => `${network}:pending:${account}`;

/** A fresh device key for valuables not yet set up, kept under the owner's account. Replaces any earlier pending key. */
export async function newPendingKey(store: KeyStore, network: Network, account: string, subtle: SubtleCrypto = crypto.subtle): Promise<CryptoKeyPair> {
  const pair = (await subtle.generateKey(ED25519, false, ["sign", "verify"])) as CryptoKeyPair;
  if (pair.privateKey.extractable) throw new Error("device key must not be extractable");
  await store.put(pendingKeyId(network, account), pair);
  return pair;
}

/** Files the pending key under the estate that was just created with it. */
export async function adoptPendingKey(store: KeyStore, network: Network, account: string, estate: EstateRef): Promise<boolean> {
  const id = pendingKeyId(network, account);
  const pair = await store.get(id);
  if (!pair) return false;
  await store.put(keyId(network, estate), pair);
  await store.delete(id);
  return true;
}

const DOMAIN = new TextEncoder().encode("balcon:heartbeat:v1");

/** Same bytes as the contract's heartbeat message: domain, then index, subindex, nonce, expiry millis (u64 LE). */
export function heartbeatMessage(estate: EstateRef, nonce: bigint, expiryMs: bigint): Uint8Array {
  const out = new Uint8Array(DOMAIN.length + 32);
  out.set(DOMAIN, 0);
  const view = new DataView(out.buffer);
  [BigInt(estate.index), BigInt(estate.subindex), nonce, expiryMs].forEach((v, i) => view.setBigUint64(DOMAIN.length + 8 * i, v, true));
  return out;
}

export async function signHeartbeat(pair: CryptoKeyPair, estate: EstateRef, nonce: bigint, expiryMs: bigint, subtle: SubtleCrypto = crypto.subtle): Promise<string> {
  const sig = new Uint8Array(await subtle.sign(ED25519, pair.privateKey, heartbeatMessage(estate, nonce, expiryMs) as BufferSource));
  return Array.from(sig, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** IndexedDB store for key pairs. CryptoKey objects are stored as they are, never exported. */
export function indexedDbKeyStore(name = "balcon", storeName = "heartbeat-keys"): KeyStore {
  const open = () =>
    new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(name, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(storeName);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  const tx = async <T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>) => {
    const db = await open();
    try {
      return await new Promise<T>((resolve, reject) => {
        const r = f(db.transaction(storeName, mode).objectStore(storeName));
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
    } finally {
      db.close();
    }
  };
  return {
    get: (id) => tx("readonly", (s) => s.get(id) as IDBRequest<CryptoKeyPair | undefined>),
    put: async (id, pair) => void (await tx("readwrite", (s) => s.put(pair, id))),
    delete: async (id) => void (await tx("readwrite", (s) => s.delete(id))),
  };
}
