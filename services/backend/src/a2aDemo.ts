/**
 * A demo caller for Balcon's agent to agent status endpoint: another agent,
 * with its own Verified by Concordium badge on testnet, asks the public status
 * of one estate's claims and pays the fee over x402.
 *
 *   A2A_BADGE=<badge> A2A_ACCOUNT=<agent wallet> A2A_KEY=<its testnet key> \
 *   BALCON_URL=https://trybalcon.vercel.app node dist/a2aDemo.js <estate index>
 *
 * The key comes from the environment only, for a dedicated testnet-only
 * account, and is never printed or written anywhere. Testnet node: the
 * public gRPC endpoint, or A2A_NODE_HOST and A2A_NODE_PORT.
 */
import { AccountAddress, CcdAmount, DataBlob, TransactionExpiry, TransactionHash, buildBasicAccountSigner } from "@concordium/web-sdk";
import { ConcordiumGRPCNodeClient } from "@concordium/web-sdk/nodejs";
import { Transaction } from "@concordium/web-sdk/transactions";
import { credentials } from "@grpc/grpc-js";
import { encodeHeader } from "./x402.js";

const env = (name: string) => {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set`);
  return v;
};

async function main(): Promise<void> {
  const index = process.argv[2];
  if (!index || !/^\d+$/.test(index)) throw new Error("usage: a2aDemo.js <estate index>");
  const badge = env("A2A_BADGE");
  const account = AccountAddress.fromBase58(env("A2A_ACCOUNT"));
  const signer = buildBasicAccountSigner(env("A2A_KEY"));
  const base = env("BALCON_URL").replace(/\/$/, "");
  const url = `${base}/api/a2a/estates/${index}/0/status`;

  const first = await fetch(url, { headers: { "X-Agent-Badge": badge } });
  const required = (await first.json()) as { error?: string; accepts?: { amount: string; payTo: string; extra: { memoHex: string; payFrom: string } }[] };
  if (first.status !== 402 || !required.accepts?.[0]) throw new Error(`expected 402, got ${first.status} ${required.error ?? ""}`);
  const terms = required.accepts[0];
  if (terms.extra.payFrom !== AccountAddress.toBase58(account)) throw new Error("A2A_ACCOUNT is not the badge's agent wallet");
  console.log(`Balcon asks ${terms.amount} microCCD to ${terms.payTo}`);

  const grpc = new ConcordiumGRPCNodeClient(process.env.A2A_NODE_HOST ?? "grpc.testnet.concordium.com", Number(process.env.A2A_NODE_PORT ?? 20000), credentials.createSsl(), { timeout: 15_000 });
  const { nonce } = await grpc.getNextAccountNonce(account);
  const memo = Buffer.from(terms.extra.memoHex, "hex");
  const tx = Transaction.transfer(
    { amount: CcdAmount.fromMicroCcd(BigInt(terms.amount)), toAddress: AccountAddress.fromBase58(terms.payTo) },
    new DataBlob(memo.buffer.slice(memo.byteOffset, memo.byteOffset + memo.byteLength) as ArrayBuffer),
  )
    .addMetadata({ sender: account, nonce, expiry: TransactionExpiry.futureMinutes(5) })
    .build();
  const hash = await grpc.sendTransaction(await Transaction.signAndFinalize(tx, signer));
  const txHash = TransactionHash.toHexString(hash);
  console.log(`paid: ${txHash}; waiting for finalization`);
  await grpc.waitForTransactionFinalization(hash, 120_000);

  const paid = await fetch(url, { headers: { "X-Agent-Badge": badge, "PAYMENT-SIGNATURE": encodeHeader({ x402Version: 2, accepted: terms, payload: { txHash } }) } });
  console.log(paid.status, JSON.stringify(await paid.json(), null, 2));
}

main().catch((e: unknown) => {
  console.error((e as Error).message);
  process.exit(1);
});
