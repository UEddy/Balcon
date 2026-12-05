/**
 * Real wallet connectors: the Concordium Browser Wallet extension, and the
 * Concordium mobile wallets over WalletConnect, and the Concordium ID app over
 * WalletConnect for V1 proof requests. Testnet only.
 */
import {
  BrowserWalletConnector,
  TESTNET,
  WalletConnectConnection,
  WalletConnectConnector,
  WalletConnectEvent,
  createWalletConnectModalConfig,
  withGenesisChainId,
  type WalletConnectMethod,
  type WalletConnection,
  type WalletConnectionDelegate,
} from "@concordium/wallet-connectors";
import type { ConnectorFactory, ConnectorHandle, WalletKind } from "./store";

export const TESTNET_GENESIS_HASH = TESTNET.genesisHash;

/** The Concordium ID app's WalletConnect method for V1 proof requests. */
export const ID_APP_PRESENTATION_METHOD = "request_verifiable_presentation_v1";

/**
 * What the ID app session asks for. The ID app accepts this full set and
 * identifies testnet by genesis hash prefix, so the network uses that format.
 */
export const ID_APP_NAMESPACE = {
  methods: ["sign_and_send_transaction", "sign_message", ID_APP_PRESENTATION_METHOD, "request_verifiable_presentation"] as unknown as WalletConnectMethod[],
  events: ["session_ping", WalletConnectEvent.ChainChanged, WalletConnectEvent.AccountsChanged, "account_disconnected", "session_event"] as unknown as WalletConnectEvent[],
};

/** Deep links the WalletConnect modal turns into concordiumidapp://wc?uri=... on a phone. */
export const ID_APP_MOBILE_WALLET = {
  id: "ConcordiumIdApp",
  name: "Concordium ID",
  links: { native: "concordiumidapp://", universal: "https://concordiumid.app/" },
};

export interface AppMetadata {
  description: string;
  appName: string;
  url: string;
  icons: string[];
}

/** Sends a V1 verification request over the session and returns the wallet's presentation JSON. */
export async function requestPresentationV1(connection: WalletConnection, request: unknown, metadata: AppMetadata): Promise<unknown> {
  if (!(connection instanceof WalletConnectConnection)) throw new Error("The ID app request needs a WalletConnect session.");
  const raw = await connection.connector.client.request<unknown>({
    topic: connection.session.topic,
    chainId: connection.chainId,
    request: { method: ID_APP_PRESENTATION_METHOD, params: { ...(request as object), metadata } },
  });
  return unwrapPresentation(raw);
}

/** Wallets may wrap the presentation, as a JSON string or an object, under verifiablePresentationJson. */
export function unwrapPresentation(raw: unknown): unknown {
  let v = raw;
  if (v && typeof v === "object" && "verifiablePresentationJson" in v) v = (v as { verifiablePresentationJson: unknown }).verifiablePresentationJson;
  if (typeof v === "string") {
    try {
      return JSON.parse(v);
    } catch {
      return v;
    }
  }
  return v;
}

export function realConnectorFactory(walletConnectProjectId: string | undefined, appUrl: string): ConnectorFactory {
  return async (kind: WalletKind, delegate: WalletConnectionDelegate): Promise<ConnectorHandle> => {
    if (kind === "browser") {
      const connector = await BrowserWalletConnector.create(delegate);
      return { connector, currentChain: () => connector.client.getSelectedChain() };
    }
    if (!walletConnectProjectId) {
      throw new Error("WalletConnect is not configured: VITE_WALLETCONNECT_PROJECT_ID is missing.");
    }
    const signClientOpts = {
      projectId: walletConnectProjectId,
      metadata: { name: "Balcon", description: "Estate vault on Concordium testnet", url: appUrl, icons: [] },
    };
    if (kind === "idapp") {
      const network = withGenesisChainId(TESTNET);
      const modalConfig = { ...createWalletConnectModalConfig(network, [ID_APP_MOBILE_WALLET]), projectId: walletConnectProjectId };
      const connector = await WalletConnectConnector.create(signClientOpts, delegate, network, ID_APP_NAMESPACE, modalConfig);
      return {
        connector,
        currentChain: async () => TESTNET.genesisHash,
        connectionId: (c) => (c as WalletConnectConnection).session.topic,
        requestPresentationV1: (c, request) =>
          requestPresentationV1(c, request, { description: "Balcon heir check", appName: "Balcon", url: appUrl, icons: [] }),
      };
    }
    const connector = await WalletConnectConnector.create(signClientOpts, delegate, TESTNET);
    // The WalletConnect session is opened for the testnet chain id only.
    return { connector, currentChain: async () => TESTNET.genesisHash };
  };
}
