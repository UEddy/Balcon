import { createPublicKey, verify } from "node:crypto";
import { describe, expect, it } from "vitest";
import { setHeartbeatKeyParameterHex } from "../src/estate/contract";
import { ed25519Supported, getOrCreateKey, heartbeatMessage, keyId, publicKeyHex, signHeartbeat, type KeyStore } from "../src/heartbeat/deviceKey";
import { heartbeatState, type HeartbeatInputs } from "../src/heartbeat/state";

const ESTATE = { index: "7001", subindex: "0" };
const memoryStore = (): KeyStore & { map: Map<string, CryptoKeyPair> } => {
  const map = new Map<string, CryptoKeyPair>();
  return { map, get: async (id) => map.get(id), put: async (id, p) => void map.set(id, p), delete: async (id) => void map.delete(id) };
};

describe("device key", () => {
  it("is supported here, generated non-extractable, and kept per network and contract", async () => {
    expect(await ed25519Supported()).toBe(true);
    const store = memoryStore();
    const a = await getOrCreateKey(store, "testnet", ESTATE);
    expect(a.privateKey.extractable).toBe(false);
    expect(await getOrCreateKey(store, "testnet", ESTATE)).toBe(a);
    const b = await getOrCreateKey(store, "testnet", { index: "7002", subindex: "0" });
    expect(await publicKeyHex(b)).not.toBe(await publicKeyHex(a));
    expect([...store.map.keys()]).toEqual(["testnet:7001:0", "testnet:7002:0"]);
    expect(keyId("testnet", ESTATE)).toBe("testnet:7001:0");
    await expect(crypto.subtle.exportKey("pkcs8", a.privateKey)).rejects.toThrow();
  });

  it("signs the contract's heartbeat bytes, verifiable with the raw public key", async () => {
    const le = (n: bigint) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(n); return b; };
    const msg = heartbeatMessage({ index: "1", subindex: "2" }, 3n, 4n);
    expect(Buffer.from(msg).equals(Buffer.concat([Buffer.from("balcon:heartbeat:v1"), le(1n), le(2n), le(3n), le(4n)]))).toBe(true);

    const pair = await getOrCreateKey(memoryStore(), "testnet", ESTATE);
    const sig = await signHeartbeat(pair, ESTATE, 9n, 1_765_000_000_000n);
    expect(sig).toMatch(/^[0-9a-f]{128}$/);
    const key = createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: Buffer.from(await publicKeyHex(pair), "hex").toString("base64url") }, format: "jwk" });
    expect(verify(null, heartbeatMessage(ESTATE, 9n, 1_765_000_000_000n), key, Buffer.from(sig, "hex"))).toBe(true);
    expect(verify(null, heartbeatMessage(ESTATE, 10n, 1_765_000_000_000n), key, Buffer.from(sig, "hex"))).toBe(false);
  });
});

describe("setHeartbeatKey parameter", () => {
  it("encodes Some(key) as tag 1 plus 32 bytes, and None as tag 0", () => {
    expect(setHeartbeatKeyParameterHex("ab".repeat(32))).toBe("01" + "ab".repeat(32));
    expect(setHeartbeatKeyParameterHex(null)).toBe("00");
    expect(() => setHeartbeatKeyParameterHex("ab")).toThrow();
  });
});

describe("check-in panel state", () => {
  const base: HeartbeatInputs = { supported: true, loggedIn: true, status: "Active", overdue: false, chainKeyHex: "k", localKeyHex: "k", streak: 0, maxStreak: 3 };
  it("offers one tap with the count left, and warns one heartbeat before the cap", () => {
    expect(heartbeatState(base)).toEqual({ kind: "ready", left: 3, lastBeforeCap: false });
    expect(heartbeatState({ ...base, streak: 1 })).toEqual({ kind: "ready", left: 2, lastBeforeCap: false });
    expect(heartbeatState({ ...base, streak: 2 })).toEqual({ kind: "ready", left: 1, lastBeforeCap: true });
    expect(heartbeatState({ ...base, streak: 3 })).toEqual({ kind: "cap-reached" });
    expect(heartbeatState({ ...base, maxStreak: 1 })).toEqual({ kind: "ready", left: 1, lastBeforeCap: true });
  });
  it("falls back to the wallet when the device or the chain state rules one tap out", () => {
    expect(heartbeatState({ ...base, supported: false }).kind).toBe("unsupported");
    expect(heartbeatState({ ...base, status: "Challenge" }).kind).toBe("not-active");
    expect(heartbeatState({ ...base, overdue: true }).kind).toBe("overdue");
    expect(heartbeatState({ ...base, chainKeyHex: null }).kind).toBe("not-set");
    expect(heartbeatState({ ...base, localKeyHex: undefined }).kind).toBe("other-device");
    expect(heartbeatState({ ...base, localKeyHex: "other" }).kind).toBe("other-device");
    expect(heartbeatState({ ...base, loggedIn: false }).kind).toBe("login-needed");
  });
});
