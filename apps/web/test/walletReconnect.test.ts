import { describe, expect, it, vi } from "vitest";

// The Create test hands the flow a placeholder for the sponsor's transaction.
vi.mock("@concordium/web-sdk/transactions", async (orig) => {
  const m = await orig<typeof import("@concordium/web-sdk/transactions")>();
  return { ...m, Transaction: { ...m.Transaction, signableFromJSON: (x: unknown) => x } };
});
import { AccountAddress, type Transaction } from "@concordium/web-sdk";
import type { WalletConnection, WalletConnectionDelegate, WalletConnector } from "@concordium/wallet-connectors";
import { COPY, errorText } from "../src/copy";
import { WalletError, WalletStore, needsReconnect, type WalletKind } from "../src/wallet/store";
import { SponsoredCreateFailed, createEstate } from "../src/estate/flows";

const TESTNET = "4221332d34e1694168c2a0c0b3fd0f273809612cb13d000d5c2e00e85f50f796";
const ACCOUNT = AccountAddress.toBase58(AccountAddress.fromBuffer(new Uint8Array(32).fill(7).buffer));
const TX = { fake: "signable" } as unknown as Transaction.Signable;
const REFUSAL = "Site is not whitelisted";

/**
 * A stand-in browser wallet that has dropped this site: requests are refused
 * with the wallet's own words until the site connects again.
 */
function droppedWallet(opts: { refusals?: number; siteConnected?: boolean; rejectConnect?: boolean } = {}) {
  let refusals = opts.refusals ?? 1;
  let siteConnected = opts.siteConnected ?? true;
  let connects = 0;
  const calls: string[] = [];
  const statesDuringConnect: (boolean | undefined)[] = [];
  let delegate!: WalletConnectionDelegate;
  let store!: WalletStore;
  const refuseOrSend = async <T>(what: string, result: T): Promise<T> => {
    calls.push(what);
    if (refusals > 0) {
      refusals -= 1;
      throw new Error(REFUSAL);
    }
    return result;
  };
  const connector: WalletConnector = {
    async connect() {
      calls.push("connect");
      const s = store?.getSnapshot();
      if (s?.status === "connected") statesDuringConnect.push(s.reconnecting);
      connects += 1;
      if (opts.rejectConnect && connects > 1) throw new Error("Connection rejected");
      siteConnected = true;
      delegate.onConnected(connection, ACCOUNT);
      return connection;
    },
    getConnections: () => [connection],
    async disconnect() {},
  };
  const connection = {
    getConnector: () => connector,
    signAndSendSponsoredTransaction: () => refuseOrSend("sponsored", "ab".repeat(32)),
    signAndSendTransaction: (_a: string, type: number) => refuseOrSend(`send ${type}`, "cd".repeat(32)),
    signMessage: () => refuseOrSend("sign", { 0: { 0: "sig" } }),
    requestVerifiablePresentation: () => refuseOrSend("proof", { proof: "ok" }),
    async disconnect() {},
  } as unknown as WalletConnection;
  const factory = async (_k: WalletKind, d: WalletConnectionDelegate) => {
    delegate = d;
    return {
      connector,
      currentChain: async () => TESTNET,
      connectedAccount: async () => (siteConnected ? ACCOUNT : undefined),
      reconnect: async () => void (await connector.connect()),
    };
  };
  return {
    calls,
    statesDuringConnect,
    async connected() {
      store = new WalletStore(factory, TESTNET);
      await store.connect("browser");
      calls.length = 0;
      return store;
    },
    dropSite() {
      siteConnected = false;
    },
  };
}

describe("wallet reconnect when the site was dropped", () => {
  it("reconnects and retries once when the first request is refused with 'Site is not whitelisted'", async () => {
    const w = droppedWallet({ refusals: 1 });
    const store = await w.connected();
    expect(await store.sendSponsored(TX)).toBe("ab".repeat(32));
    expect(w.calls).toEqual(["sponsored", "connect", "sponsored"]);
    expect(w.statesDuringConnect.at(-1)).toBe(true);
    expect(store.getSnapshot()).toMatchObject({ status: "connected", account: ACCOUNT });
    expect((store.getSnapshot() as { reconnecting?: boolean }).reconnecting).toBeUndefined();
  });

  it("covers payment, create, save, heartbeat key and check-in: every send and sign", async () => {
    const sends: [string, (s: WalletStore) => Promise<unknown>][] = [
      ["payment", (s) => s.sendTransferWithMemo(ACCOUNT, 1n, new Uint8Array([1]))],
      ["transfer", (s) => s.sendTransfer(ACCOUNT, 1n)],
      ["create, save, heartbeat key, check-in (sponsored)", (s) => s.sendSponsored(TX)],
      ["create (owner pays)", (s) => s.sendInitContract("ab".repeat(32), "init_balcon_estate", {}, "AA==", 30_000n).catch((e) => (needsReconnect(e) ? Promise.reject(e) : "schema"))],
      ["sign", (s) => s.signMessage("hello")],
      ["proof", (s) => s.requestPresentation("00", [] as never)],
    ];
    for (const [name, send] of sends) {
      const w = droppedWallet({ refusals: 1 });
      const store = await w.connected();
      await expect(send(store), name).resolves.toBeDefined();
      expect(w.calls.filter((c) => c === "connect"), name).toHaveLength(1);
    }
  });

  it("checks the connection first: a dropped site is connected again before the request is sent", async () => {
    const w = droppedWallet({ refusals: 0 });
    const store = await w.connected();
    w.dropSite();
    expect(await store.sendSponsored(TX)).toBe("ab".repeat(32));
    expect(w.calls).toEqual(["connect", "sponsored"]);
  });

  it("retries only once, then shows the plain message instead of the wallet's words", async () => {
    const w = droppedWallet({ refusals: 5 });
    const store = await w.connected();
    const e = await store.sendSponsored(TX).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(WalletError);
    expect(e).toMatchObject({ code: "reconnect", message: COPY.walletReconnect });
    expect(w.calls).toEqual(["sponsored", "connect", "sponsored"]);
    expect(errorText(e)).toBe("Your wallet needs to reconnect to Balcon. Approve it in the wallet.");
  });

  it("does not ask twice: after a reconnect from the check, a refusal is not retried again", async () => {
    const w = droppedWallet({ refusals: 1 });
    const store = await w.connected();
    w.dropSite();
    await expect(store.sendSponsored(TX)).rejects.toMatchObject({ code: "reconnect" });
    expect(w.calls).toEqual(["connect", "sponsored"]);
  });

  it("shows the plain message when the owner turns the reconnect down", async () => {
    const w = droppedWallet({ refusals: 1, rejectConnect: true });
    const store = await w.connected();
    await expect(store.sendSponsored(TX)).rejects.toMatchObject({ code: "reconnect", message: COPY.walletReconnect });
  });

  it("leaves other wallet errors alone", async () => {
    const w = droppedWallet({ refusals: 0 });
    const store = await w.connected();
    const conn = (store as unknown as { connection: { signAndSendSponsoredTransaction: () => Promise<string> } }).connection;
    conn.signAndSendSponsoredTransaction = async () => {
      throw new Error("Transaction rejected");
    };
    await expect(store.sendSponsored(TX)).rejects.toThrow("Transaction rejected");
    expect(w.calls).toEqual([]);
  });

  it("errorText never shows the raw refusal", () => {
    expect(errorText(new Error(REFUSAL))).toBe(COPY.walletReconnect);
  });

  it("a reconnect refusal on Create does not turn into the pay-the-fee-yourself offer", async () => {
    const api = {
      get: async () => ({ ok: true, status: 200, body: { executor: ACCOUNT, moduleRef: "ab".repeat(32) } }),
      post: async () => ({ ok: true, status: 200, body: { transaction: {}, spendId: "x" } }),
    };
    const wallet = {
      account: () => ACCOUNT,
      sendSponsored: async () => {
        throw new WalletError("reconnect", COPY.walletReconnect);
      },
      signMessage: async () => ({}),
    };
    const settings = { checkinIntervalMs: 60_000n, challengePeriodMs: 60_000n, maxHeartbeatStreak: 3, heartbeatKeyHex: null };
    const e = await createEstate(api as never, wallet as never, settings as never, { tries: 1, intervalMs: 0, sleep: async () => {} }).catch((x: unknown) => x);
    expect(e).not.toBeInstanceOf(SponsoredCreateFailed);
    expect(e).toMatchObject({ code: "reconnect" });
  });
});
