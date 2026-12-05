import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { AccountAddress, type Transaction } from "@concordium/web-sdk";
import type { WalletConnection, WalletConnectionDelegate, WalletConnector } from "@concordium/wallet-connectors";
import { WalletError, WalletStore, type WalletKind } from "../src/wallet/store";

const TESTNET = "4221332d34e1694168c2a0c0b3fd0f273809612cb13d000d5c2e00e85f50f796";
const OTHER = "9dd9ca4d19e9393877d2c44b70f89acbfc0883c2243e5eeaecc0d1cd0503f478";
const ACCOUNT = AccountAddress.toBase58(AccountAddress.fromBuffer(new Uint8Array(32).fill(7).buffer));
const ACCOUNT2 = AccountAddress.toBase58(AccountAddress.fromBuffer(new Uint8Array(32).fill(8).buffer));

/** A fake wallet that behaves like the connectors: it calls the delegate. */
function fakeWallet(opts: { chain?: string; account?: string; refuse?: boolean; fail?: string } = {}) {
  const sent: { sender: string; tx: unknown }[] = [];
  let delegate!: WalletConnectionDelegate;
  let factoryCalls = 0;
  const connector: WalletConnector = {
    async connect() {
      if (opts.fail) throw new Error(opts.fail);
      if (opts.refuse) return undefined;
      delegate.onConnected(connection, "account" in opts ? opts.account : ACCOUNT);
      return connection;
    },
    getConnections: () => [connection],
    async disconnect() {},
  };
  const connection = {
    getConnector: () => connector,
    async signAndSendSponsoredTransaction(sender: AccountAddress.Type, tx: Transaction.Signable) {
      sent.push({ sender: AccountAddress.toBase58(sender), tx });
      return "ab".repeat(32);
    },
    async requestVerifiablePresentation() {
      return { proof: "ok" };
    },
    async disconnect() {
      delegate.onDisconnected(connection);
    },
  } as unknown as WalletConnection;
  const factory = async (_kind: WalletKind, d: WalletConnectionDelegate) => {
    factoryCalls += 1;
    delegate = d;
    return { connector, currentChain: async () => ("chain" in opts ? opts.chain : TESTNET) };
  };
  return { factory, connection, sent, get delegate() { return delegate; }, get factoryCalls() { return factoryCalls; } };
}

const TX = { fake: "signable" } as unknown as Transaction.Signable;

describe("wallet store", () => {
  it("connects, reports account and testnet, and notifies subscribers", async () => {
    const w = fakeWallet();
    const store = new WalletStore(w.factory, TESTNET);
    const seen: string[] = [];
    store.subscribe(() => seen.push(store.getSnapshot().status));
    await store.connect("browser");
    expect(store.getSnapshot()).toEqual({ status: "connected", kind: "browser", account: ACCOUNT, onTestnet: true });
    expect(seen[0]).toBe("connecting");
    expect(seen.at(-1)).toBe("connected");
  });

  it("sends a sponsored transaction as the connected account", async () => {
    const w = fakeWallet();
    const store = new WalletStore(w.factory, TESTNET);
    await store.connect("browser");
    expect(await store.sendSponsored(TX)).toBe("ab".repeat(32));
    expect(w.sent).toEqual([{ sender: ACCOUNT, tx: TX }]);
  });

  it("refuses to send when the wallet is on another chain", async () => {
    const w = fakeWallet({ chain: OTHER });
    const store = new WalletStore(w.factory, TESTNET);
    await store.connect("browser");
    await expect(store.sendSponsored(TX)).rejects.toMatchObject({ code: "wrong-network" });
    expect(w.sent).toEqual([]);
  });

  it("treats an unknown chain as not testnet", async () => {
    const w = fakeWallet({ chain: undefined });
    const store = new WalletStore(w.factory, TESTNET);
    await store.connect("browser");
    expect(store.getSnapshot()).toMatchObject({ status: "connected", onTestnet: false });
    await expect(store.sendSponsored(TX)).rejects.toBeInstanceOf(WalletError);
  });

  it("follows a chain switch to and from testnet", async () => {
    const w = fakeWallet();
    const store = new WalletStore(w.factory, TESTNET);
    await store.connect("browser");
    w.delegate.onChainChanged(w.connection, OTHER);
    await expect(store.sendSponsored(TX)).rejects.toMatchObject({ code: "wrong-network" });
    w.delegate.onChainChanged(w.connection, TESTNET);
    await expect(store.sendSponsored(TX)).resolves.toBeTypeOf("string");
  });

  it("follows an account switch and refuses to send with no account", async () => {
    const w = fakeWallet();
    const store = new WalletStore(w.factory, TESTNET);
    await store.connect("browser");
    w.delegate.onAccountChanged(w.connection, ACCOUNT2);
    await store.sendSponsored(TX);
    expect(w.sent[0]?.sender).toBe(ACCOUNT2);
    w.delegate.onAccountChanged(w.connection, undefined);
    await expect(store.sendSponsored(TX)).rejects.toMatchObject({ code: "no-account" });
  });

  it("refuses to send before connecting", async () => {
    const store = new WalletStore(fakeWallet().factory, TESTNET);
    await expect(store.sendSponsored(TX)).rejects.toMatchObject({ code: "not-connected" });
    await expect(store.requestPresentation("c", [])).rejects.toMatchObject({ code: "not-connected" });
  });

  it("returns to idle when the user cancels, and records connector errors", async () => {
    const refused = new WalletStore(fakeWallet({ refuse: true }).factory, TESTNET);
    await refused.connect("walletconnect");
    expect(refused.getSnapshot()).toEqual({ status: "idle" });

    const failing = new WalletStore(fakeWallet({ fail: "Browser wallet not found" }).factory, TESTNET);
    await failing.connect("browser");
    expect(failing.getSnapshot()).toEqual({ status: "error", kind: "browser", message: "Browser wallet not found" });
  });

  it("goes idle when the wallet disconnects, and ignores events from stale connections", async () => {
    const w = fakeWallet();
    const store = new WalletStore(w.factory, TESTNET);
    await store.connect("browser");
    const stale = { getConnector: () => undefined } as unknown as WalletConnection;
    w.delegate.onAccountChanged(stale, ACCOUNT2);
    expect(store.getSnapshot()).toMatchObject({ account: ACCOUNT });
    w.delegate.onDisconnected(w.connection);
    expect(store.getSnapshot()).toEqual({ status: "idle" });
  });

  it("creates each connector once and reuses it on reconnect", async () => {
    const w = fakeWallet();
    const store = new WalletStore(w.factory, TESTNET);
    await store.connect("browser");
    await store.disconnect();
    await store.connect("browser");
    expect(w.factoryCalls).toBe(1);
  });

  it("rejects a second connect while one is in progress", async () => {
    const w = fakeWallet();
    const store = new WalletStore(w.factory, TESTNET);
    const first = store.connect("browser");
    await expect(store.connect("browser")).rejects.toMatchObject({ code: "busy" });
    await first;
  });
});

describe("pinned wallet packages", () => {
  it("wallet-connectors loads with browser-wallet-api-helpers 3.3.0 and targets testnet", async () => {
    // Resolve the helpers copy that wallet-connectors itself loads, then read its version.
    const fromConnectors = createRequire(createRequire(import.meta.url).resolve("@concordium/wallet-connectors"));
    let dir = dirname(fromConnectors.resolve("@concordium/browser-wallet-api-helpers"));
    while (!existsSync(join(dir, "package.json")) || JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).name !== "@concordium/browser-wallet-api-helpers") dir = dirname(dir);
    expect(JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).version).toBe("3.3.0");
    const wc = await import("@concordium/wallet-connectors");
    expect(wc.TESTNET.genesisHash).toBe(TESTNET);
    expect(typeof wc.BrowserWalletConnector.create).toBe("function");
  });
});
