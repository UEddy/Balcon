import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { TESTNET_GENESIS_HASH, realConnectorFactory } from "./wallet/connectors";
import { WalletStore } from "./wallet/store";

const store = new WalletStore(
  realConnectorFactory(import.meta.env.VITE_WALLETCONNECT_PROJECT_ID, window.location.origin),
  TESTNET_GENESIS_HASH,
);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App wallet={store} />
  </StrictMode>,
);
