/**
 * Proof that the executor account controls itself, for CIS-8004 setAgentWallet.
 * Runs ON THE DROPLET with /etc/balcon/backend.env, so the executor key is read
 * from the environment and is never printed, logged or written anywhere.
 *
 *   agentWallet.js --token-id <n> --owner <base58> [--deadline-minutes <m>] [--registry <index,subindex>]
 *
 * The agent's owner (Eddy, from his own wallet) submits setAgentWallet; the new
 * wallet (the executor) must sign the 162-byte CIS-8004 message with plain
 * Ed25519 over the bytes, no message prefix, as Concordium's Agent Registry
 * service documents for set_agent_wallet_canonical_bytes. The tool reads the
 * live wallet nonce and genesis hash from the node, signs, checks the signature
 * against the executor's on-chain key, and prints only the signature and the
 * exact parameters to submit. It sends nothing.
 */
import { createPublicKey, verify } from "node:crypto";
import {
  AccountAddress,
  BlockHash,
  ContractAddress,
  ContractName,
  EntrypointName,
  Parameter,
  ReceiveName,
  ReturnValue,
  type ConcordiumGRPCClient,
} from "@concordium/web-sdk";
import { z } from "zod";
import { connectNode, signingAccount } from "./node.js";
import type { Config } from "./config.js";

export const DOMAIN = Buffer.from("CIS-8004/v1/setAgentWallet", "ascii");
/** Concordium's testnet CIS-8004 Agent Registry, as its Agent Registry service reports for testnet. */
export const TESTNET_REGISTRY = { index: 12802n, subindex: 0n };
/** Its module on testnet, from the same service's contract_info. */
export const TESTNET_REGISTRY_MODULE = "0e57473715d1c2a364fa626b8783688db32b7fac9d0e2fc97043da91e1a7d3eb";
/** Testnet genesis block hash (CAIP-2 ccd:4221332d34e1694168c2a0c0b3fd0f27). */
export const TESTNET_GENESIS = "4221332d34e1694168c2a0c0b3fd0f273809612cb13d000d5c2e00e85f50f796";

/** A fresh ArrayBuffer holding exactly these bytes, as the SDK's signer and Parameter take. */
export const arrayBuffer = (u: Uint8Array): ArrayBuffer => new Uint8Array(u).buffer as ArrayBuffer;

const u64le = (v: bigint) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(v);
  return b;
};

export interface WalletMessageFields {
  tokenId: bigint;
  owner: AccountAddress.Type;
  newWallet: AccountAddress.Type;
  nonce: bigint;
  deadlineMs: bigint;
  registry: { index: bigint; subindex: bigint };
  genesisHashHex: string;
}

/**
 * The 162 bytes the new wallet signs: domain (26), token_id u64 LE (8), owner (32),
 * new_wallet (32), wallet_set_nonce u64 LE (8), deadline ms u64 LE (8),
 * contract index and subindex u64 LE (16), genesis hash (32).
 */
export function setAgentWalletMessage(f: WalletMessageFields): Uint8Array {
  const genesis = Buffer.from(f.genesisHashHex, "hex");
  if (genesis.length !== 32) throw new Error("genesis hash must be 32 bytes");
  const out = Buffer.concat([
    DOMAIN,
    u64le(f.tokenId),
    Buffer.from(AccountAddress.toBuffer(f.owner)),
    Buffer.from(AccountAddress.toBuffer(f.newWallet)),
    u64le(f.nonce),
    u64le(f.deadlineMs),
    u64le(f.registry.index),
    u64le(f.registry.subindex),
    genesis,
  ]);
  if (out.length !== 162) throw new Error(`message is ${out.length} bytes, expected 162`);
  return new Uint8Array(out);
}

/** AgentTokenId: a one-byte length (8), then the id as u64 LE. */
export const agentTokenId = (tokenId: bigint) => Buffer.concat([Buffer.from([8]), u64le(tokenId)]);

/**
 * The setAgentWallet parameter: token_id, new_wallet, deadline, then the
 * signature as AccountSignatures with one credential (0) and one key (0),
 * tagged Ed25519: 01 00 01 00 00 then the 64 signature bytes.
 */
export function setAgentWalletParameter(f: { tokenId: bigint; newWallet: AccountAddress.Type; deadlineMs: bigint; signatureHex: string }): Uint8Array {
  const sig = Buffer.from(f.signatureHex, "hex");
  if (sig.length !== 64) throw new Error("signature must be 64 bytes");
  return new Uint8Array(
    Buffer.concat([agentTokenId(f.tokenId), Buffer.from(AccountAddress.toBuffer(f.newWallet)), u64le(f.deadlineMs), Buffer.from([1, 0, 1, 0, 0]), sig]),
  );
}

/** getAgentWalletNonce returns Option<u64>: 00 for no agent, or 01 and the nonce as u64 LE. */
export function parseNonce(ret: Uint8Array): bigint | undefined {
  const b = Buffer.from(ret);
  if (b.length === 1 && b[0] === 0) return undefined;
  if (b.length === 9 && b[0] === 1) return b.readBigUInt64LE(1);
  throw new Error("unexpected getAgentWalletNonce answer");
}

export const Args = z
  .object({
    tokenId: z.string().regex(/^\d{1,20}$/).transform(BigInt).refine((v) => v < 2n ** 64n),
    owner: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{50}$/),
    deadlineMinutes: z.coerce.number().int().min(5).max(24 * 60).default(30),
    registry: z
      .string()
      .regex(/^\d{1,20},\d{1,20}$/)
      .transform((s) => {
        const [i, j] = s.split(",");
        return { index: BigInt(i!), subindex: BigInt(j!) };
      })
      .optional(),
  })
  .strict();

export function parseArgs(argv: string[]): z.infer<typeof Args> {
  const names: Record<string, string> = { "--token-id": "tokenId", "--owner": "owner", "--deadline-minutes": "deadlineMinutes", "--registry": "registry" };
  const out: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const name = names[argv[i]!];
    const v = argv[i + 1];
    if (!name) throw new Error(`unknown argument ${argv[i]}`);
    if (v === undefined) throw new Error(`${argv[i]} needs a value`);
    out[name] = v;
    i++;
  }
  return Args.parse(out);
}

/** The lines the tool prints: the signature and the parameters to submit. Never anything derived from the key but the signature. */
export function report(f: WalletMessageFields, signatureHex: string): string[] {
  const param = setAgentWalletParameter({ tokenId: f.tokenId, newWallet: f.newWallet, deadlineMs: f.deadlineMs, signatureHex });
  return [
    `Registry contract: <${f.registry.index},${f.registry.subindex}>, entrypoint setAgentWallet, sent by the owner ${AccountAddress.toBase58(f.owner)}`,
    `token_id: ${f.tokenId}`,
    `new_wallet: ${AccountAddress.toBase58(f.newWallet)}`,
    `deadline_unix_ms: ${f.deadlineMs} (${new Date(Number(f.deadlineMs)).toISOString()})`,
    `wallet_set_nonce signed: ${f.nonce}`,
    `signature_hex: ${signatureHex}`,
    `parameter_hex: ${Buffer.from(param).toString("hex")}`,
  ];
}

async function readNonce(grpc: ConcordiumGRPCClient, registry: { index: bigint; subindex: bigint }, tokenId: bigint): Promise<bigint> {
  const contract = ContractAddress.create(registry.index, registry.subindex);
  const info = await grpc.getInstanceInfo(contract);
  const name = ContractName.fromInitName(info.name);
  const r = await grpc.invokeContract({
    contract,
    method: ReceiveName.create(name, EntrypointName.fromString("getAgentWalletNonce")),
    parameter: Parameter.fromBuffer(arrayBuffer(agentTokenId(tokenId))),
  });
  if (r.tag !== "success" || !r.returnValue) throw new Error("getAgentWalletNonce failed: is the token id right?");
  const nonce = parseNonce(ReturnValue.toBuffer(r.returnValue));
  if (nonce === undefined) throw new Error(`no agent with token id ${tokenId}`);
  return nonce;
}

const Env = z.object({
  BALCON_NODE_HOST: z.string().min(1).default("grpc.testnet.concordium.com"),
  BALCON_NODE_PORT: z.coerce.number().int().min(1).max(65535).default(20000),
  BALCON_EXECUTOR_ACCOUNT: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{50}$/),
  BALCON_EXECUTOR_KEY: z.string().regex(/^[0-9a-fA-F]{64}$/),
});

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const env = Env.safeParse(process.env);
  if (!env.success) throw new Error(`environment incomplete: ${env.error.issues.map((i) => i.path.join(".")).join(", ")}`);
  const grpc = connectNode(env.data as unknown as Config);
  const executor = signingAccount(env.data.BALCON_EXECUTOR_ACCOUNT, env.data.BALCON_EXECUTOR_KEY);

  const genesisHashHex = BlockHash.toHexString((await grpc.getConsensusStatus()).genesisBlock);
  if (genesisHashHex !== TESTNET_GENESIS) throw new Error("the node is not on Concordium testnet");
  const registry = args.registry ?? TESTNET_REGISTRY;
  const fields: WalletMessageFields = {
    tokenId: args.tokenId,
    owner: AccountAddress.fromBase58(args.owner),
    newWallet: executor.address,
    nonce: await readNonce(grpc, registry, args.tokenId),
    deadlineMs: BigInt(Date.now() + args.deadlineMinutes * 60_000),
    registry,
    genesisHashHex,
  };
  const message = setAgentWalletMessage(fields);
  const signed = await executor.signer.sign(arrayBuffer(message));
  const signatureHex = signed[0]?.[0];
  if (!signatureHex) throw new Error("signer gave no signature for credential 0, key 0");

  // Check against the executor's key on-chain, so a wrong key fails here, not in the owner's transaction.
  const info = await grpc.getAccountInfo(executor.address);
  const cred = info.accountCredentials[0]?.value.contents as { credentialPublicKeys?: { keys: Record<number, { verifyKey: string }> } } | undefined;
  const verifyKey = cred?.credentialPublicKeys?.keys[0]?.verifyKey;
  if (!verifyKey) throw new Error("executor account has no credential 0, key 0");
  const pub = createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: Buffer.from(verifyKey, "hex").toString("base64url") }, format: "jwk" });
  if (!verify(null, message, pub, Buffer.from(signatureHex, "hex"))) throw new Error("signature does not match the executor's on-chain key");

  for (const line of report(fields, signatureHex)) console.log(line);
  console.log(`Valid until the deadline, and only while the wallet nonce is still ${fields.nonce}. Nothing was sent.`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  });
}
