import { useEffect, useState } from "react";
import { COPY } from "../copy";
import { fetchApi } from "../estate/api";
import { checkIn, realWaiter, sendHeartbeat, setHeartbeatKey, type EstateRef, type FlowWallet } from "../estate/flows";
import { ed25519Supported, getOrCreateKey, indexedDbKeyStore, keyId, publicKeyHex, signHeartbeat, type KeyStore } from "../heartbeat/deviceKey";
import { heartbeatState } from "../heartbeat/state";
import { formatSpan, liveness, type Liveness } from "../heartbeat/liveness";
import type { EstateJson } from "./OwnerPage";

const NETWORK = "testnet" as const;
const TICK_MS = 15_000;
/** This browser's device keys, shared with the setup screen. */
export const keyStore: KeyStore = indexedDbKeyStore();

/**
 * Check-in: one tap with this device's key after a passkey login, or the
 * owner's wallet as the fallback (always offered while the owner can check in).
 */
export function CheckInPanel(props: {
  estate: EstateRef;
  view: EstateJson;
  loggedIn: boolean;
  busy: boolean;
  run: (label: string, f: () => Promise<string | void>) => Promise<void>;
  flowWallet: FlowWallet;
  refresh: () => Promise<void>;
}) {
  const { estate, view, loggedIn, busy, run, flowWallet, refresh } = props;
  const [supported, setSupported] = useState<boolean>();
  const [localKeyHex, setLocalKeyHex] = useState<string>();
  // Re-checks the clock so warnings appear as the deadline nears, without a reload.
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    let live = true;
    void (async () => {
      const ok = await ed25519Supported();
      const pair = ok ? await keyStore.get(keyId(NETWORK, estate)).catch(() => undefined) : undefined;
      const hex = pair ? await publicKeyHex(pair) : undefined;
      if (live) {
        setSupported(ok);
        setLocalKeyHex(hex);
      }
    })();
    return () => {
      live = false;
    };
  }, [estate.index, estate.subindex]);

  if (supported === undefined) return null;
  const deadline = Number(view.lastCheckin ? new Date(view.lastCheckin).getTime() : 0) + Number(view.checkinIntervalMs);
  const state = heartbeatState({
    supported,
    loggedIn,
    status: view.status.kind,
    overdue: now > deadline,
    chainKeyHex: view.heartbeatKeyHex,
    localKeyHex,
    streak: view.heartbeatStreak,
    maxStreak: view.maxHeartbeatStreak,
  });

  const enable = () =>
    run("heartbeat-key", async () => {
      const pair = await getOrCreateKey(keyStore, NETWORK, estate);
      const hex = await publicKeyHex(pair);
      await setHeartbeatKey(fetchApi, flowWallet, estate, hex, realWaiter);
      setLocalKeyHex(hex);
      await refresh();
      return COPY.oneTap.setUpDone;
    });

  const disable = () =>
    run("heartbeat-key", async () => {
      await setHeartbeatKey(fetchApi, flowWallet, estate, null, realWaiter);
      await keyStore.delete(keyId(NETWORK, estate));
      setLocalKeyHex(undefined);
      await refresh();
      return COPY.oneTap.turnedOff;
    });

  const tap = () =>
    run("heartbeat", async () => {
      const pair = await getOrCreateKey(keyStore, NETWORK, estate);
      const tx = await sendHeartbeat(fetchApi, estate, BigInt(view.heartbeatNonce), (nonce, expiryMs) => signHeartbeat(pair, estate, nonce, expiryMs), Date.now, realWaiter);
      await refresh();
      return `${COPY.oneTap.checkedIn} (${tx})`;
    });

  const walletCheckIn = () =>
    run("checkin", async () => {
      const tx = await checkIn(fetchApi, flowWallet, estate, realWaiter);
      await refresh();
      return `${COPY.oneTap.checkedIn} (${tx})`;
    });

  const canWallet = view.status.kind !== "Settled";
  const watch = liveness({
    status: view.status.kind,
    lastCheckinMs: view.lastCheckin ? new Date(view.lastCheckin).getTime() : 0,
    checkinIntervalMs: Number(view.checkinIntervalMs),
    challengePeriodMs: Number(view.challengePeriodMs),
    attestedAtMs: view.items.flatMap((i) => {
      const at = (i.attestation as { at?: string } | null)?.at;
      return !i.released && at ? [new Date(at).getTime()] : [];
    }),
    heartbeatKeySet: !!view.heartbeatKeyHex,
    streak: view.heartbeatStreak,
    maxStreak: view.maxHeartbeatStreak,
    now,
  });

  return (
    <div>
      <LivenessWarning watch={watch} />
      {watch.level === "ok" && <p>{COPY.nextDue(new Date(deadline).toLocaleString())}</p>}
      {state.kind === "ready" && (
        <>
          {state.lastBeforeCap ? <p role="status">{COPY.oneTap.lastBeforeCap}</p> : <p>{COPY.oneTap.left(state.left)}</p>}
          <button disabled={busy} onClick={() => void tap()} data-shortcut="checkin" aria-keyshortcuts="C">
            {COPY.oneTap.checkIn}
          </button>
        </>
      )}
      {state.kind === "unsupported" && <p>{COPY.oneTap.unsupported}</p>}
      {state.kind === "not-active" && <p>{COPY.oneTap.notActive}</p>}
      {state.kind === "login-needed" && <p>{COPY.oneTap.loginNeeded}</p>}
      {state.kind === "cap-reached" && <p role="status">{COPY.oneTap.capReached}</p>}
      {state.kind === "not-set" && (
        <>
          <p>{COPY.oneTap.intro}</p>
          <button disabled={busy} onClick={() => void enable()}>
            {COPY.oneTap.setUp}
          </button>
        </>
      )}
      {state.kind === "other-device" && (
        <>
          <p>{COPY.oneTap.otherDevice}</p>
          <button disabled={busy} onClick={() => void enable()}>
            {COPY.oneTap.useThisDevice}
          </button>
        </>
      )}
      {canWallet && (
        <p>
          <button className={state.kind === "ready" || state.kind === "not-set" || state.kind === "other-device" ? "secondary" : undefined} disabled={busy} onClick={() => void walletCheckIn()}>
            {COPY.checkIn}
          </button>
        </p>
      )}
      {view.heartbeatKeyHex && view.status.kind !== "Settled" && (
        <p>
          <button className="link" disabled={busy} onClick={() => void disable()}>
            {COPY.oneTap.turnOff}
          </button>
        </p>
      )}
    </div>
  );
}

/** The liveness watch's warning, shown above the check-in buttons. */
export function LivenessWarning({ watch }: { watch: Liveness }) {
  const at = (ms: number) => new Date(ms).toLocaleString();
  switch (watch.level) {
    case "none":
    case "ok":
      return null;
    case "soon":
    case "urgent":
      return (
        <p role={watch.level === "urgent" ? "alert" : "status"}>
          {(watch.level === "urgent" ? COPY.liveness.urgent : COPY.liveness.soon)(formatSpan(watch.leftMs), at(watch.deadlineMs))}
          {watch.walletOnly ? ` ${COPY.liveness.walletOnly}` : ""}
        </p>
      );
    case "overdue":
      return <p role="alert">{COPY.liveness.overdue(at(watch.deadlineMs))}</p>;
    case "claims-open":
      return (
        <p role="alert">
          {COPY.liveness.claimsOpen}
          {watch.firstHandoverMs !== undefined ? ` ${COPY.liveness.claimed(watch.claimed, at(watch.firstHandoverMs))}` : ""}
        </p>
      );
  }
}
