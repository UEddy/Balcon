/**
 * Deploys the balcon_estate module to testnet. Runs ON THE DROPLET, under
 * systemd-run with /etc/balcon/backend.env, so the executor key is read from
 * the environment and never typed, printed or written anywhere.
 *
 *   deployModule.js --module <file> --expect-ref <hex64> --source-link <url> [--send]
 *
 * Without --send it only checks and prints what it would do (a dry run). It
 * refuses a module whose reference differs from the one CI published, or
 * whose embedded build information lacks the published source link. If the
 * module is already on-chain it says so and sends nothing. Either way it
 * finishes by reading the module back from the node and comparing bytes.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  AccountAddress,
  ModuleReference,
  Transaction,
  TransactionExpiry,
  TransactionHash,
  convertEnergyToMicroCcd,
  type ConcordiumGRPCClient,
} from "@concordium/web-sdk";
import { z } from "zod";
import { assertSucceeded, connectNode, signingAccount } from "./node.js";
import type { Config } from "./config.js";

/** The module reference: SHA-256 over the versioned module (u32 BE version, u32 BE length, Wasm bytes). */
export function moduleRefOf(file: Uint8Array): string {
  const b = Buffer.from(file);
  if (b.length < 8) throw new Error("not a versioned module");
  const version = b.readUInt32BE(0);
  const len = b.readUInt32BE(4);
  if (version !== 1) throw new Error(`expected a V1 module, got version ${version}`);
  if (b.length !== 8 + len) throw new Error("module length does not match its header");
  return createHash("sha256").update(b).digest("hex");
}

export const DeployArgs = z
  .object({
    module: z.string().min(1),
    expectRef: z.string().regex(/^[0-9a-f]{64}$/),
    sourceLink: z.url({ protocol: /^https$/ }).refine((u) => u.startsWith("https://github.com/UEddy/Balcon/releases/download/"), "source link must be a Balcon release asset"),
    send: z.boolean(),
  })
  .strict();
export type DeployArgs = z.infer<typeof DeployArgs>;

export function parseArgs(argv: string[]): DeployArgs {
  const out: Record<string, unknown> = { send: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--send") out.send = true;
    else if (a === "--module" || a === "--expect-ref" || a === "--source-link") {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} needs a value`);
      out[a === "--module" ? "module" : a === "--expect-ref" ? "expectRef" : "sourceLink"] = v;
    } else throw new Error(`unknown argument ${a}`);
  }
  return DeployArgs.parse(out);
}

/** Checks the file against what CI published. Returns the Wasm bytes to deploy. */
export function checkModule(file: Uint8Array, args: Pick<DeployArgs, "expectRef" | "sourceLink">): Uint8Array {
  const ref = moduleRefOf(file);
  if (ref !== args.expectRef) throw new Error(`module reference ${ref} differs from the expected ${args.expectRef}`);
  const b = Buffer.from(file);
  if (!b.includes(Buffer.from("concordium-build-info"))) throw new Error("module has no embedded build information");
  if (!b.includes(Buffer.from(args.sourceLink))) throw new Error("module's build information does not carry the published source link");
  return new Uint8Array(b.subarray(8));
}

/** The module's Wasm bytes as stored on-chain, or undefined if no such module is deployed. */
async function onChainSource(grpc: ConcordiumGRPCClient, ref: string): Promise<Uint8Array | undefined> {
  try {
    return (await grpc.getModuleSource(ModuleReference.fromHexString(ref))).source;
  } catch (e) {
    if (/not found|NOT_FOUND/i.test(String(e))) return undefined;
    throw e;
  }
}

/** Confirms the chain holds exactly the bytes that were checked. */
async function confirmOnChain(grpc: ConcordiumGRPCClient, ref: string, wasm: Uint8Array): Promise<void> {
  const chain = await onChainSource(grpc, ref);
  if (!chain) throw new Error(`module ${ref} is not on testnet`);
  if (!Buffer.from(chain).equals(Buffer.from(wasm))) throw new Error(`module ${ref} on testnet differs from the checked file`);
  console.log(`On testnet: module ${ref} matches the checked file byte for byte.`);
}

const Env = z.object({
  BALCON_NODE_HOST: z.string().min(1).default("grpc.testnet.concordium.com"),
  BALCON_NODE_PORT: z.coerce.number().int().min(1).max(65535).default(20000),
  BALCON_NETWORK: z.literal("testnet").default("testnet"),
  BALCON_EXECUTOR_ACCOUNT: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{50}$/),
  BALCON_EXECUTOR_KEY: z.string().regex(/^[0-9a-fA-F]{64}$/),
});

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const env = Env.safeParse(process.env);
  if (!env.success) throw new Error(`environment incomplete: ${env.error.issues.map((i) => i.path.join(".")).join(", ")}`);
  const wasm = checkModule(new Uint8Array(readFileSync(args.module)), args);
  const grpc = connectNode(env.data as unknown as Config);
  const sender = signingAccount(env.data.BALCON_EXECUTOR_ACCOUNT, env.data.BALCON_EXECUTOR_KEY);
  console.log(`Module ${args.expectRef} (${wasm.length} bytes), source ${args.sourceLink}`);
  if (await onChainSource(grpc, args.expectRef)) {
    console.log("Already on testnet. Nothing sent.");
    await confirmOnChain(grpc, args.expectRef, wasm);
    return;
  }
  const { nonce } = await grpc.getNextAccountNonce(sender.address);
  const signable = Transaction.deployModule({ source: wasm, version: 1 })
    .addMetadata({ sender: sender.address, nonce, expiry: TransactionExpiry.futureMinutes(5) })
    .build();
  const fee = convertEnergyToMicroCcd(Transaction.getEnergyCost(signable), await grpc.getBlockChainParameters()).microCcdAmount;
  const info = await grpc.getAccountInfo(sender.address);
  console.log(`Sender ${AccountAddress.toBase58(sender.address)}, balance ${info.accountAmount.microCcdAmount} microCCD, fee about ${fee} microCCD.`);
  if (!args.send) {
    console.log("Dry run: nothing sent. Add --send to deploy.");
    return;
  }
  const hash = await grpc.sendTransaction(await Transaction.signAndFinalize(signable, sender.signer));
  console.log(`Sent ${TransactionHash.toHexString(hash)}; waiting for finalization.`);
  assertSucceeded(await grpc.waitForTransactionFinalization(hash, 180_000), "deployModule");
  console.log(`Deployed module ${args.expectRef} in transaction ${TransactionHash.toHexString(hash)}.`);
  await confirmOnChain(grpc, args.expectRef, wasm);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  });
}
