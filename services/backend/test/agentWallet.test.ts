import { generateKeyPairSync, verify } from "node:crypto";
import { describe, expect, it } from "vitest";
import { AccountAddress, buildBasicAccountSigner } from "@concordium/web-sdk";
import { DOMAIN, arrayBuffer, TESTNET_GENESIS, TESTNET_REGISTRY, parseArgs, parseNonce, report, setAgentWalletMessage, setAgentWalletParameter, type WalletMessageFields } from "../src/agentWallet.js";

const addr = (n: number) => AccountAddress.fromBuffer(new Uint8Array(32).fill(n).buffer);
const FIELDS: WalletMessageFields = {
  tokenId: 10n,
  owner: addr(1),
  newWallet: addr(2),
  nonce: 3n,
  deadlineMs: 1_765_000_000_000n,
  registry: TESTNET_REGISTRY,
  genesisHashHex: TESTNET_GENESIS,
};
const le = (v: bigint) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(v);
  return b.toString("hex");
};

describe("setAgentWallet proof", () => {
  it("lays out the 162-byte CIS-8004 message field by field", () => {
    const m = Buffer.from(setAgentWalletMessage(FIELDS));
    expect(m.length).toBe(162);
    expect(DOMAIN.length).toBe(26);
    expect(m.subarray(0, 26).toString("ascii")).toBe("CIS-8004/v1/setAgentWallet");
    expect(m.subarray(26, 34).toString("hex")).toBe(le(10n));
    expect(m.subarray(34, 66).equals(Buffer.alloc(32, 1))).toBe(true);
    expect(m.subarray(66, 98).equals(Buffer.alloc(32, 2))).toBe(true);
    expect(m.subarray(98, 106).toString("hex")).toBe(le(3n));
    expect(m.subarray(106, 114).toString("hex")).toBe(le(1_765_000_000_000n));
    expect(m.subarray(114, 130).toString("hex")).toBe(le(12802n) + le(0n));
    expect(m.subarray(130).toString("hex")).toBe(TESTNET_GENESIS);
  });

  it("builds the parameter with the AgentTokenId prefix and a one-key AccountSignatures map", () => {
    const sig = "ab".repeat(64);
    const p = Buffer.from(setAgentWalletParameter({ tokenId: 10n, newWallet: addr(2), deadlineMs: 5n, signatureHex: sig })).toString("hex");
    expect(p).toBe("08" + le(10n) + "02".repeat(32) + le(5n) + "0100010000" + sig);
    expect(() => setAgentWalletParameter({ tokenId: 1n, newWallet: addr(2), deadlineMs: 5n, signatureHex: "ab" })).toThrow();
  });

  it("reads the Option<u64> nonce", () => {
    expect(parseNonce(new Uint8Array([0]))).toBeUndefined();
    expect(parseNonce(Buffer.from("01" + le(7n), "hex"))).toBe(7n);
    expect(() => parseNonce(new Uint8Array([2]))).toThrow();
  });

  it("signs plain Ed25519 over the bytes with the environment's key, and prints only the signature and parameters", async () => {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    const seedHex = Buffer.from(privateKey.export({ format: "jwk" }).d!, "base64url").toString("hex");
    const message = setAgentWalletMessage(FIELDS);
    const sig = (await buildBasicAccountSigner(seedHex).sign(arrayBuffer(message)))[0]![0]!;
    expect(verify(null, message, publicKey, Buffer.from(sig, "hex"))).toBe(true);
    const out = report(FIELDS, sig).join("\n");
    expect(out).toContain(`signature_hex: ${sig}`);
    expect(out).toContain("parameter_hex: 08");
    expect(out).not.toContain(seedHex);
    expect(out.toLowerCase()).not.toContain(seedHex.toLowerCase());
  });

  it("takes only the token id, owner, deadline and registry as arguments", () => {
    expect(parseArgs(["--token-id", "10", "--owner", AccountAddress.toBase58(addr(1))])).toMatchObject({ tokenId: 10n, deadlineMinutes: 30 });
    expect(() => parseArgs(["--key", "aa"])).toThrow();
    expect(() => parseArgs(["--token-id", "10", "--owner", AccountAddress.toBase58(addr(1)), "--deadline-minutes", "100000"])).toThrow();
  });
});
