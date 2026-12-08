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
import { scrub, wcLog } from "./wcLog";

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

/**
 * The link the ID app opens, in the format Concordium's @concordium/verification-web-ui
 * uses for its QR code and for a tap on the phone: concordiumidapp://wc?uri=<encoded wc link>.
 */
export function idAppLink(wcUri: string): string {
  if (!wcUri.startsWith("wc:")) throw new Error("not a WalletConnect pairing link");
  return `concordiumidapp://wc?uri=${encodeURIComponent(wcUri)}`;
}

/**
 * The link for the Concordium Wallet: the plain wc: pairing link. Its Android
 * source (github.com/Concordium/cryptox-android, WalletConnectViewModel.handleUri)
 * registers the wc and cryptox-wc schemes, but for a pairing it hands the link
 * exactly as received to the WalletConnect pairing call, so only the plain wc:
 * form can pair; a wrapped cryptox-wc://wc?uri=... link would fail there.
 */
export function walletPairingLink(wcUri: string): string {
  if (!wcUri.startsWith("wc:")) throw new Error("not a WalletConnect pairing link");
  return wcUri;
}

/**
 * Connects like WalletConnectConnector.connect, but hands the pairing link to the
 * page (drawn as our own QR code and tap link) instead of opening the WalletConnect modal.
 * With log, records the proposal and how it was answered (never the link itself).
 */
export function connectWithPairingLink(
  connector: WalletConnectConnector,
  onPairingLink: (link: string | undefined) => void,
  linkFor: (wcUri: string) => string = idAppLink,
  log?: (line: string) => void,
) {
  let cancel: () => void = () => {};
  const connect = async (): Promise<WalletConnectConnection | undefined> => {
    const cancelled = new Promise<undefined>((resolve) => (cancel = () => resolve(undefined)));
    try {
      const ns = { chains: [connector.chainId], ...connector.namespaceConfig };
      log?.(`proposal: chains ${ns.chains.join(", ")}; methods ${ns.methods.join(", ")}; events ${ns.events.join(", ")}`);
      const { uri, approval } = await connector.client.connect({ requiredNamespaces: { ccd: ns } });
      if (uri) onPairingLink(linkFor(uri));
      log?.("pairing link shown; waiting for the wallet's answer");
      let session;
      try {
        session = await Promise.race([approval(), cancelled]);
      } catch (e) {
        const err = e as { code?: number; message?: string };
        log?.(`rejected: ${err.code !== undefined ? `code ${err.code}, ` : ""}${scrub(err.message ?? String(e))}`);
        throw e;
      }
      if (!session) {
        log?.("cancelled before any answer. If the wallet showed an error, it failed before the proposal reached it (pairing).");
        return undefined;
      }
      const accounts = session.namespaces["ccd"]?.accounts ?? [];
      log?.(`approved: chains ${(session.namespaces["ccd"]?.chains ?? []).join(", ")}; ${accounts.length} account(s); methods ${(session.namespaces["ccd"]?.methods ?? []).join(", ")}`);
      const connection = new WalletConnectConnection(connector, connector.chainId, session);
      connector.connections.set(session.topic, connection);
      connector.delegate.onConnected(connection, connection.getConnectedAccount());
      return connection;
    } finally {
      onPairingLink(undefined);
    }
  };
  return { connect, cancel: () => cancel() };
}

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
  return async (kind: WalletKind, delegate: WalletConnectionDelegate, onPairingLink: (link: string | undefined) => void): Promise<ConnectorHandle> => {
    if (kind === "browser") {
      const connector = await BrowserWalletConnector.create(delegate);
      return {
        connector,
        currentChain: () => connector.client.getSelectedChain(),
        connectedAccount: () => connector.getConnectedAccount(),
        // Prompts the owner when the wallet has no account connected to this site, or is locked.
        reconnect: async () => void (await connector.connect()),
      };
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
      // Our own QR code and tap link replace the WalletConnect modal for the ID app.
      const pairing = connectWithPairingLink(connector, onPairingLink);
      connector.connect = pairing.connect;
      return {
        connector,
        cancelConnect: pairing.cancel,
        currentChain: async () => TESTNET.genesisHash,
        connectionId: (c) => (c as WalletConnectConnection).session.topic,
        requestPresentationV1: (c, request) =>
          requestPresentationV1(c, request, { description: "Balcon heir check", appName: "Balcon", url: appUrl, icons: [] }),
      };
    }
    if (kind === "cwallet") {
      // The heir's second path (and the /idtest diagnostic): the Concordium Wallet with the ID app's
      // namespace. Its source accepts chain ccd:<genesis hash prefix> and every
      // method here, including request_verifiable_presentation_v1.
      const network = withGenesisChainId(TESTNET);
      const connector = await WalletConnectConnector.create(signClientOpts, delegate, network, ID_APP_NAMESPACE, { ...createWalletConnectModalConfig(network, []), projectId: walletConnectProjectId });
      const pairing = connectWithPairingLink(connector, onPairingLink, walletPairingLink, (l) => wcLog.push(`Concordium Wallet ${l}`));
      connector.connect = pairing.connect;
      return {
        connector,
        cancelConnect: pairing.cancel,
        currentChain: async () => TESTNET.genesisHash,
        connectionId: (c) => (c as WalletConnectConnection).session.topic,
        requestPresentationV1: (c, request) =>
          requestPresentationV1(c, request, { description: "Balcon heir check", appName: "Balcon", url: appUrl, icons: [] }).catch((e: unknown) => {
            wcLog.push(`Concordium Wallet proof request refused: ${scrub(e instanceof Error ? e.message : String(e))}`);
            throw e;
          }),
      };
    }
    const connector = await WalletConnectConnector.create(signClientOpts, delegate, TESTNET);
    // The WalletConnect session is opened for the testnet chain id only.
    return { connector, currentChain: async () => TESTNET.genesisHash };
  };
}
