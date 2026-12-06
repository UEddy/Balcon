import { describe, expect, it } from "vitest";
import type { WalletConnectConnector, WalletConnectionDelegate } from "@concordium/wallet-connectors";
import { connectWithPairingLink, idAppLink } from "../src/wallet/connectors";
import { WalletStore, type WalletKind, type WalletState } from "../src/wallet/store";

const WC = "wc:7f6e@2?relay-protocol=irn&symKey=abc123";
const TESTNET = "4221332d34e1694168c2a0c0b3fd0f273809612cb13d000d5c2e00e85f50f796";

/** A connector whose client hands out a pairing uri and waits until the test approves. */
function fakeConnector() {
  let approve!: (s: unknown) => void;
  const connected: unknown[] = [];
  const connector = {
    chainId: "ccd:4221332d34e1694168c2a0c0b3fd0f27",
    namespaceConfig: { methods: [], events: [] },
    connections: new Map(),
    delegate: { onConnected: (c: unknown) => connected.push(c) },
    client: {
      connect: async (o: unknown) => {
        (connector as { lastConnect?: unknown }).lastConnect = o;
        return { uri: WC, approval: () => new Promise((r) => (approve = r)) };
      },
    },
  };
  const session = { topic: "t1", namespaces: { ccd: { accounts: ["ccd:4221332d34e1694168c2a0c0b3fd0f27:3kBx2h5Y2veb4hZgAJWPrr8RyQESKm5TjzF3ti1QQ4VSYLwK1G"] } } };
  return { connector: connector as unknown as WalletConnectConnector & { lastConnect?: unknown }, approve: () => approve(session), connected };
}

describe("ID app pairing", () => {
  it("uses the official concordiumidapp://wc?uri= format", () => {
    expect(idAppLink(WC)).toBe(`concordiumidapp://wc?uri=${encodeURIComponent(WC)}`);
    expect(idAppLink(WC)).not.toContain("@");
    expect(() => idAppLink("https://evil.example")).toThrow();
  });

  it("shows the link instead of the WalletConnect modal, then connects on approval", async () => {
    const f = fakeConnector();
    const links: (string | undefined)[] = [];
    const p = connectWithPairingLink(f.connector, (l) => links.push(l));
    const done = p.connect();
    await new Promise((r) => setTimeout(r, 0));
    expect(links).toEqual([idAppLink(WC)]);
    expect(f.connector.lastConnect).toEqual({ requiredNamespaces: { ccd: { chains: ["ccd:4221332d34e1694168c2a0c0b3fd0f27"], methods: [], events: [] } } });
    f.approve();
    const connection = await done;
    expect(connection?.session.topic).toBe("t1");
    expect(f.connector.connections.get("t1")).toBe(connection);
    expect(f.connected).toEqual([connection]);
    expect(links).toEqual([idAppLink(WC), undefined]);
  });

  it("cancels and clears the link", async () => {
    const f = fakeConnector();
    const links: (string | undefined)[] = [];
    const p = connectWithPairingLink(f.connector, (l) => links.push(l));
    const done = p.connect();
    await new Promise((r) => setTimeout(r, 0));
    p.cancel();
    expect(await done).toBeUndefined();
    expect(links.at(-1)).toBeUndefined();
  });

  it("puts the link in the store's connecting state, and cancel returns to idle", async () => {
    let cancel!: () => void;
    const factory = async (_k: WalletKind, _d: WalletConnectionDelegate, onLink: (l: string | undefined) => void) => {
      const connector = {
        connect: () =>
          new Promise<undefined>((resolve) => {
            onLink(idAppLink(WC));
            cancel = () => {
              onLink(undefined);
              resolve(undefined);
            };
          }),
        getConnections: () => [],
        disconnect: async () => {},
      };
      return { connector, currentChain: async () => TESTNET, cancelConnect: () => cancel() };
    };
    const store = new WalletStore(factory as never, TESTNET);
    const states: WalletState[] = [];
    store.subscribe(() => states.push(store.getSnapshot()));
    const done = store.connect("idapp");
    await new Promise((r) => setTimeout(r, 0));
    expect(store.getSnapshot()).toEqual({ status: "connecting", kind: "idapp", pairingLink: idAppLink(WC) });
    store.cancelConnect();
    await done;
    expect(store.getSnapshot()).toEqual({ status: "idle" });
  });
});
