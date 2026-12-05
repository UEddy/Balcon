import { useSyncExternalStore } from "react";
import type { WalletState, WalletStore } from "./store";

/** Current wallet state; re-renders when the wallet connects, switches account or chain, or disconnects. */
export function useWallet(store: WalletStore): WalletState {
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}
