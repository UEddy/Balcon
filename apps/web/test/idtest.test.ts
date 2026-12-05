import { describe, expect, it } from "vitest";
import { WalletConnectConnection, type WalletConnectConnector, type WalletConnection, type WalletConnectionDelegate, type WalletConnector } from "@concordium/wallet-connectors";
import { ID_APP_MOBILE_WALLET, ID_APP_NAMESPACE, ID_APP_PRESENTATION_METHOD, requestPresentationV1, unwrapPresentation } from "../src/wallet/connectors";
import { WalletError, WalletStore, type WalletKind } from "../src/wallet/store";
import { runIdTest, type IdTestStep } from "../src/idtest/flow";

const TESTNET = "4221332d34e1694168c2a0c0b3fd0f273809612cb13d000d5c2e00e85f50f796";
const CHAIN_ID = "ccd:4221332d34e1694168c2a0c0b3fd0f27";
const META = { description: "d", appName: "Balcon", url: "https://trybalcon.vercel.app", icons: [] };

function fakeIdApp(chain = TESTNET) {
  let delegate!: WalletConnectionDelegate;
  const asked: unknown[] = [];
  const connector: WalletConnector = {
    async connect() {
      delegate.onConnected(connection, undefined);
      return connection;
    },
    getConnections: () => [connection],
    async disconnect() {},
  };
  const connection = { getConnector: () => connector, async disconnect() {} } as unknown as WalletConnection;
  const factory = async (kind: WalletKind, d: WalletConnectionDelegate) => {
    delegate = d;
    if (kind !== "idapp") return { connector, currentChain: async () => chain };
    return {
      connector,
      currentChain: async () => chain,
      connectionId: () => "topic-1",
      requestPresentationV1: async (_c: WalletConnection, request: unknown) => {
        asked.push(request);
        return { presentation: true };
      },
    };
  };
  return { factory, asked };
}

describe("ID app connection", () => {
  it("asks the ID app over the session and returns its presentation", async () => {
    const w = fakeIdApp();
    const store = new WalletStore(w.factory, TESTNET);
    await store.connect("idapp");
    expect(store.connectionId()).toBe("topic-1");
    expect(await store.requestPresentationV1({ req: 1 })).toEqual({ presentation: true });
    expect(w.asked).toEqual([{ req: 1 }]);
  });

  it("refuses V1 requests from wallets that cannot answer them, and off testnet", async () => {
    const browser = new WalletStore(fakeIdApp().factory, TESTNET);
    await browser.connect("browser");
    await expect(browser.requestPresentationV1({})).rejects.toMatchObject({ code: "unsupported" });
    const off = new WalletStore(fakeIdApp("00".repeat(32)).factory, TESTNET);
    await off.connect("idapp");
    await expect(off.requestPresentationV1({})).rejects.toBeInstanceOf(WalletError);
    await expect(off.requestPresentationV1({})).rejects.toMatchObject({ code: "wrong-network" });
  });

  it("sends request_verifiable_presentation_v1 on the session topic with the request and metadata", async () => {
    const calls: unknown[] = [];
    const connector = {
      client: {
        request: async (args: unknown) => {
          calls.push(args);
          return { verifiablePresentationJson: "{\"type\":\"vp\"}" };
        },
      },
    } as unknown as WalletConnectConnector;
    const connection = new WalletConnectConnection(connector, CHAIN_ID, { topic: "t-9" } as never);
    expect(await requestPresentationV1(connection, { challenge: "c" }, META)).toEqual({ type: "vp" });
    expect(calls).toEqual([{ topic: "t-9", chainId: CHAIN_ID, request: { method: "request_verifiable_presentation_v1", params: { challenge: "c", metadata: META } } }]);
  });

  it("asks the ID app for the V1 method and deep links to it", () => {
    expect(ID_APP_PRESENTATION_METHOD).toBe("request_verifiable_presentation_v1");
    expect(ID_APP_NAMESPACE.methods).toContain("request_verifiable_presentation_v1");
    expect(ID_APP_MOBILE_WALLET.links.native).toBe("concordiumidapp://");
    expect(unwrapPresentation({ a: 1 })).toEqual({ a: 1 });
  });
});

describe("ID app test flow", () => {
  const backend = (over: Partial<Record<string, { status: number; body: unknown }>> = {}) => {
    const posted: { path: string; body: unknown }[] = [];
    return {
      posted,
      post: async (path: string, body: unknown) => {
        posted.push({ path, body });
        return (
          over[path] ??
          (path === "/api/idtest/request"
            ? { status: 200, body: { testId: "id-1", request: { r: 1 }, anchorTx: "aa" } }
            : { status: 200, body: { ok: true, credentials: [] } })
        );
      },
    };
  };

  it("anchors, asks the app, and sends its answer for verification", async () => {
    const b = backend();
    const steps: IdTestStep[] = [];
    const end = await runIdTest({ post: b.post, connectionId: () => "topic", requestPresentationV1: async (r) => ({ answer: r }) }, (s) => steps.push(s));
    expect(steps.map((s) => s.step)).toEqual(["anchoring", "waiting-for-app", "verifying", "done"]);
    expect(end).toEqual({ step: "done", anchorTx: "aa", report: { ok: true, credentials: [] } });
    expect(b.posted).toEqual([
      { path: "/api/idtest/request", body: { connectionId: "topic", attribute: "idDocNo" } },
      { path: "/api/idtest/verify", body: { testId: "id-1", presentation: { answer: { r: 1 } } } },
    ]);
  });

  it("stops on a backend refusal or a wallet rejection, without verifying", async () => {
    const refused = backend({ "/api/idtest/request": { status: 429, body: { error: "daily-limit" } } });
    const r1 = await runIdTest({ post: refused.post, connectionId: () => "t", requestPresentationV1: async () => ({}) }, () => {});
    expect(r1).toEqual({ step: "failed", message: "Backend refused the request: daily-limit" });
    const b = backend();
    const r2 = await runIdTest({ post: b.post, connectionId: () => "t", requestPresentationV1: async () => { throw new Error("User rejected"); } }, () => {});
    expect(r2).toEqual({ step: "failed", message: "User rejected" });
    expect(b.posted.map((p) => p.path)).toEqual(["/api/idtest/request"]);
  });
});
