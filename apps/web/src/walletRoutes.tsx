/**
 * The pages that need a wallet, loaded only when one of them is opened, so the
 * landing page and /judges stay light on a phone.
 */
import { HeirPage } from "./heir/HeirPage";
import { OwnerPage } from "./owner/OwnerPage";
import { IdTestPage } from "./idtest/IdTestPage";
import { AgentPage } from "./agent/AgentPage";
import { TESTNET_GENESIS_HASH, realConnectorFactory } from "./wallet/connectors";
import { WalletStore } from "./wallet/store";

const store = new WalletStore(
  realConnectorFactory(import.meta.env.VITE_WALLETCONNECT_PROJECT_ID, window.location.origin),
  TESTNET_GENESIS_HASH,
);

export const WALLET_PATHS = ["/app", "/heir", "/idtest", "/agent"] as const;

export default function WalletRoutes({ path }: { path: (typeof WALLET_PATHS)[number] }) {
  switch (path) {
    case "/app":
      return <OwnerPage wallet={store} />;
    case "/heir":
      return <HeirPage wallet={store} />;
    case "/idtest":
      return <IdTestPage wallet={store} />;
    case "/agent":
      return <AgentPage wallet={store} />;
  }
}
