import type { WalletStore } from "./wallet/store";
import { useWallet } from "./wallet/useWallet";

/** Plain first screen: connect a wallet on testnet. Design comes later. */
export function App({ wallet }: { wallet: WalletStore }) {
  const state = useWallet(wallet);
  return (
    <main>
      <h1>Balcon</h1>
      <p>Concordium testnet</p>
      {state.status === "connected" ? (
        <section>
          <p>Account: {state.account ?? "none selected"}</p>
          <p>Network: {state.onTestnet ? "testnet" : "not testnet, switch the wallet to testnet"}</p>
          <button onClick={() => void wallet.disconnect()}>Disconnect</button>
        </section>
      ) : (
        <section>
          <button disabled={state.status === "connecting"} onClick={() => void wallet.connect("browser")}>
            Browser wallet
          </button>
          <button disabled={state.status === "connecting"} onClick={() => void wallet.connect("walletconnect")}>
            Mobile wallet or ID app
          </button>
          {state.status === "error" && <p role="alert">{state.message}</p>}
        </section>
      )}
    </main>
  );
}
