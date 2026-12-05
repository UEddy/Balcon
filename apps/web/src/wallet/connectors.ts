/**
 * Real wallet connectors: the Concordium Browser Wallet extension, and the
 * Concordium mobile wallets and ID app over WalletConnect. Testnet only.
 */
import {
  BrowserWalletConnector,
  TESTNET,
  WalletConnectConnector,
  type WalletConnectionDelegate,
} from "@concordium/wallet-connectors";
import type { ConnectorFactory, ConnectorHandle, WalletKind } from "./store";

export const TESTNET_GENESIS_HASH = TESTNET.genesisHash;

export function realConnectorFactory(walletConnectProjectId: string | undefined, appUrl: string): ConnectorFactory {
  return async (kind: WalletKind, delegate: WalletConnectionDelegate): Promise<ConnectorHandle> => {
    if (kind === "browser") {
      const connector = await BrowserWalletConnector.create(delegate);
      return { connector, currentChain: () => connector.client.getSelectedChain() };
    }
    if (!walletConnectProjectId) {
      throw new Error("WalletConnect is not configured: VITE_WALLETCONNECT_PROJECT_ID is missing.");
    }
    const connector = await WalletConnectConnector.create(
      {
        projectId: walletConnectProjectId,
        metadata: { name: "Balcon", description: "Estate vault on Concordium testnet", url: appUrl, icons: [] },
      },
      delegate,
      TESTNET,
    );
    // The WalletConnect session is opened for the testnet chain id only.
    return { connector, currentChain: async () => TESTNET.genesisHash };
  };
}
