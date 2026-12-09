/**
 * Salt escrow tool (escrow.ts). Two halves, each run on a backend under
 * systemd-run with its own /etc/balcon/backend.env, so no key is ever typed,
 * printed or written to a file.
 *
 * On Balcon's droplet, seal one estate's salts for the owner's backup:
 *
 *   saltEscrow.js seal <index> <subindex> <backup backend URL> > escrow.json
 *
 * It reads the backup's /api/config, refuses unless the account that backend
 * signs with is the estate's backup executor on-chain, and seals every salt
 * to that backend's public notes key. The output holds no salt in the clear.
 *
 * On the backup's backend, store them:
 *
 *   saltEscrow.js open < escrow.json
 *
 * It stores nothing unless this backend's account is the estate's backup or
 * executor on-chain and every salt opens. From then on its agent loop takes
 * over once Balcon has gone quiet (autoOpen.ts) and checks heirs' proofs.
 */
import { AccountAddress } from "@concordium/web-sdk";
import { loadConfig } from "./config.js";
import { isBalconModule } from "./sponsor.js";
import { EscrowFile, importEscrow, sealEstate } from "./escrow.js";
import { connectNode, NodeChain, SponsorNode, signingAccount } from "./node.js";
import { loadNotesKey } from "./notes.js";
import { SpendCap } from "./spendCap.js";
import { Store } from "./store.js";
import { CONCORDIUM_TESTNET_CAIP2 } from "./x402.js";

async function stdinText(): Promise<string> {
  const parts: Buffer[] = [];
  for await (const c of process.stdin) parts.push(c as Buffer);
  return Buffer.concat(parts).toString("utf8");
}

async function main(): Promise<void> {
  const [cmd, ...args] = process.argv.slice(2);
  const config = loadConfig();
  const grpc = connectNode(config);
  const store = new Store(config.BALCON_DB_PATH);
  const executor = signingAccount(config.BALCON_EXECUTOR_ACCOUNT, config.BALCON_EXECUTOR_KEY);
  const chain = new NodeChain(grpc, executor, () => undefined);
  const sponsor = new SponsorNode(grpc, signingAccount(config.BALCON_SPONSOR_ACCOUNT, config.BALCON_SPONSOR_KEY), config.BALCON_MODULE_REF, new SpendCap(store, config.BALCON_SPONSOR_DAILY_CAP_MICROCCD));
  const modules = { moduleRef: config.BALCON_MODULE_REF.toLowerCase(), previousModuleRefs: config.BALCON_PREVIOUS_MODULE_REFS };
  const isBalconEstate = async (e: { index: bigint; subindex: bigint }) => isBalconModule(await sponsor.instanceModule(e), modules);
  try {
    const [a0, a1, a2] = args;
    if (cmd === "seal" && args.length === 3 && a0 !== undefined && a1 !== undefined && a2 !== undefined && /^\d+$/.test(a0) && /^\d+$/.test(a1)) {
      const estate = { index: BigInt(a0), subindex: BigInt(a1) };
      if (!(await isBalconEstate(estate))) throw new Error("not a Balcon estate");
      const view = await chain.readEstate(estate);
      if (!view.backupExecutor) throw new Error("the owner has named no backup for this estate");
      const r = await fetch(`${a2.replace(/\/$/, "")}/api/config`);
      if (!r.ok) throw new Error(`the backup's backend answered ${r.status}`);
      const remote = (await r.json()) as { executor?: string; notesPublicKeyHex?: string };
      if (remote.executor !== AccountAddress.toBase58(view.backupExecutor)) throw new Error("that backend does not sign as this estate's backup executor");
      if (!remote.notesPublicKeyHex || !/^04[0-9a-f]{128}$/.test(remote.notesPublicKeyHex)) throw new Error("that backend gave no notes key");
      const secrets = store.secretsOf(estate);
      if (secrets.length === 0) throw new Error("this backend holds no salts for that estate");
      const file = await sealEstate(secrets, estate, CONCORDIUM_TESTNET_CAIP2, new Uint8Array(Buffer.from(remote.notesPublicKeyHex, "hex")));
      process.stdout.write(`${JSON.stringify(file, null, 2)}\n`);
      console.error(`sealed ${secrets.length} salts of <${estate.index},${estate.subindex}> for ${remote.executor}`);
    } else if (cmd === "open" && args.length === 0) {
      const file = EscrowFile.parse(JSON.parse(await stdinText()));
      const key = await loadNotesKey(config.BALCON_NOTES_KEY);
      const result = await importEscrow(
        {
          network: CONCORDIUM_TESTNET_CAIP2,
          key,
          executor: AccountAddress.toBase58(executor.address),
          isBalconEstate,
          roles: async (e) => {
            const v = await chain.readEstate(e);
            return { executor: AccountAddress.toBase58(v.executor), backup: v.backupExecutor ? AccountAddress.toBase58(v.backupExecutor) : null };
          },
          put: (e, commitment, salt, attribute) => store.putEscrowedSecret(e, commitment, { salt, attribute }),
        },
        file,
      );
      if (!result.ok) throw new Error(`refused: ${result.reason}`);
      console.error(`stored ${result.stored} salts of <${result.estate.index},${result.estate.subindex}>; the agent now watches this estate`);
    } else {
      throw new Error("usage: saltEscrow.js seal <index> <subindex> <backup backend URL> | saltEscrow.js open < escrow.json");
    }
  } finally {
    store.close();
  }
}

main().catch((e: unknown) => {
  console.error((e as Error).message);
  process.exit(1);
});
