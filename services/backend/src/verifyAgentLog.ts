/**
 * Anyone can check Balcon's agent: fetches the public action log and its
 * anchors, rebuilds the hash chain (verifyLog.ts), and reads each anchor's
 * register_data transaction from a Concordium testnet node to confirm the
 * chain hash on-chain is the one the log reached. Reads only; sends nothing.
 *
 *   BALCON_URL=https://trybalcon.vercel.app node dist/verifyAgentLog.js
 *
 * Testnet node: the public gRPC endpoint, or NODE_HOST and NODE_PORT.
 */
import { TransactionHash, TransactionStatusEnum, TransactionSummaryType } from "@concordium/web-sdk";
import { ConcordiumGRPCNodeClient } from "@concordium/web-sdk/nodejs";
import { credentials } from "@grpc/grpc-js";
import { checkLog, type LogAnchor, type LogEntry } from "./verifyLog.js";

async function getJson<T>(url: string): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url} answered ${r.status}`);
  return (await r.json()) as T;
}

async function main(): Promise<void> {
  const base = (process.env.BALCON_URL ?? "https://trybalcon.vercel.app").replace(/\/$/, "");
  const entries: LogEntry[] = [];
  let genesis = "00".repeat(32);
  for (let from: number | null = 1; from !== null; ) {
    const page: { genesis: string; entries: LogEntry[]; next: number | null } = await getJson(`${base}/api/agent/log?from=${from}`);
    genesis = page.genesis;
    entries.push(...page.entries);
    from = page.next;
  }
  const { anchors } = await getJson<{ anchors: LogAnchor[] }>(`${base}/api/agent/log/anchors`);
  const check = checkLog(entries, anchors, genesis);
  if (!check.ok) throw new Error(`row ${check.seq}: ${check.problem}`);
  console.log(`log: ${check.rows} rows, chain intact, head ${check.head}; ${check.decisions} published decision records match their hashes`);

  const grpc = new ConcordiumGRPCNodeClient(process.env.NODE_HOST ?? "grpc.testnet.concordium.com", Number(process.env.NODE_PORT ?? 20000), credentials.createSsl(), { timeout: 15_000 });
  let failed = 0;
  for (const a of anchors) {
    const status = await grpc.getBlockItemStatus(TransactionHash.fromHexString(a.txHash));
    let onChain: string | undefined;
    if (status.status === TransactionStatusEnum.Finalized) {
      const s = status.outcome.summary as { type?: string; dataRegistered?: { data: string } };
      if (s.type === TransactionSummaryType.AccountTransaction) onChain = s.dataRegistered?.data;
    }
    const ok = onChain === a.chainHash;
    if (!ok) failed++;
    console.log(`${ok ? "ok  " : "FAIL"} ${a.day} row ${a.seq}: ${a.txHash} registers ${onChain ?? "nothing"}`);
  }
  if (failed > 0) throw new Error(`${failed} anchor(s) do not match the chain`);
  console.log(anchors.length === 0 ? "no anchors yet" : `all ${anchors.length} anchors match the chain`);
}

main().catch((e: unknown) => {
  console.error((e as Error).message);
  process.exit(1);
});
