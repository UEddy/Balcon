import { useCallback, useEffect, useState } from "react";
import { startAuthentication, startRegistration } from "@simplewebauthn/browser";
import type { WalletStore } from "../wallet/store";
import { useWallet } from "../wallet/useWallet";
import { fetchApi, ok } from "../estate/api";
import { formatCcd } from "../estate/ccd";
import { checkIn, createEstate, loginPasskey, paySetupFee, realWaiter, registerPasskey, saveMap, sessionAccount, type AppConfig, type EstateRef, type FlowWallet } from "../estate/flows";
import { MapEditor, toNewItems, type DraftItem } from "./MapEditor";

interface EstateJson {
  owner: string;
  status: { kind: string; since?: string };
  lastCheckin: string;
  checkinIntervalMs: string;
  challengePeriodMs: string;
  items: { id: number; kind: string; amountMicroCcd: string; attestation: unknown; released: boolean }[];
}

const DAY_MS = 86_400_000n;
const webauthn = { startRegistration, startAuthentication };
const storeKey = (account: string) => `balcon:estate:testnet:${account}`;

/** Plain owner dashboard. Design comes later. */
export function OwnerPage({ wallet }: { wallet: WalletStore }) {
  const state = useWallet(wallet);
  const account = state.status === "connected" && state.onTestnet ? state.account : undefined;
  const [config, setConfig] = useState<AppConfig>();
  const [estate, setEstate] = useState<EstateRef>();
  const [view, setView] = useState<EstateJson>();
  const [setupPaid, setSetupPaid] = useState<boolean>();
  const [session, setSession] = useState<string>();
  const [draft, setDraft] = useState<DraftItem[]>([]);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [days, setDays] = useState({ checkin: "30", challenge: "7", streak: "3" });
  const [openIndex, setOpenIndex] = useState("");

  const flowWallet: FlowWallet = {
    account: () => wallet.account(),
    sendSponsored: (tx) => wallet.sendSponsored(tx),
    sendTransfer: (to, micro) => wallet.sendTransfer(to, micro),
    signMessage: (m) => wallet.signMessage(m),
  };

  const run = async (label: string, f: () => Promise<string | void>) => {
    setBusy(label);
    setError("");
    setMessage("");
    try {
      const m = await f();
      if (m) setMessage(m);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy("");
    }
  };

  const refresh = useCallback(async (e: EstateRef) => {
    setView(ok<EstateJson>(await fetchApi.get(`/api/estates/${e.index}/${e.subindex}`)));
    const r = await fetchApi.post(`/api/estates/${e.index}/${e.subindex}/setup`, {});
    setSetupPaid(r.status === 200);
  }, []);

  useEffect(() => {
    void fetchApi.get("/api/config").then((r) => r.status === 200 && setConfig(r.body as AppConfig));
    void sessionAccount(fetchApi).then(setSession);
  }, []);

  useEffect(() => {
    if (!account) return;
    const saved = localStorage.getItem(storeKey(account));
    if (saved) setEstate(JSON.parse(saved) as EstateRef);
  }, [account]);

  useEffect(() => {
    if (estate) void refresh(estate).catch((e: Error) => setError(e.message));
  }, [estate, refresh]);

  const choose = (e: EstateRef) => {
    if (account) localStorage.setItem(storeKey(account), JSON.stringify(e));
    setEstate(e);
    setDraft([]);
  };

  if (state.status !== "connected") {
    return (
      <main>
        <h1>Balcon</h1>
        <p>Concordium testnet. Connect the wallet that owns, or will own, the estate.</p>
        <button disabled={state.status === "connecting"} onClick={() => void wallet.connect("browser")}>
          Browser wallet
        </button>
        <button disabled={state.status === "connecting"} onClick={() => void wallet.connect("walletconnect")}>
          Mobile wallet
        </button>
        {state.status === "error" && <p role="alert">{state.message}</p>}
        <p>
          <a href="/heir">I am an heir</a>
        </p>
      </main>
    );
  }

  const isOwner = view && account && view.owner === account;
  const loggedIn = session !== undefined && session === account;

  return (
    <main>
      <h1>Balcon</h1>
      <p>
        Account <code>{state.account ?? "none selected"}</code> {state.onTestnet ? "on testnet" : "(switch the wallet to testnet)"}{" "}
        <button onClick={() => void wallet.disconnect()}>Disconnect</button>
      </p>
      {config && <p>Executor <code>{config.executor}</code>; setup fee {formatCcd(config.setupFeeMicroCcd)}</p>}

      {!estate ? (
        <section>
          <h2>Create your estate</h2>
          <label>
            Check in at least every <input value={days.checkin} onChange={(e) => setDays({ ...days, checkin: e.target.value })} size={4} /> days
          </label>
          <label>
            Challenge period <input value={days.challenge} onChange={(e) => setDays({ ...days, challenge: e.target.value })} size={4} /> days
          </label>
          <label>
            Device check-ins in a row before a wallet check-in is needed <input value={days.streak} onChange={(e) => setDays({ ...days, streak: e.target.value })} size={3} />
          </label>
          <button
            disabled={!!busy || !account}
            onClick={() =>
              void run("create", async () => {
                const r = await createEstate(fetchApi, flowWallet, { checkinIntervalMs: BigInt(days.checkin) * DAY_MS, challengePeriodMs: BigInt(days.challenge) * DAY_MS, maxHeartbeatStreak: Number(days.streak) }, realWaiter);
                choose(r.estate);
                return `Estate created at <${r.estate.index},${r.estate.subindex}> (transaction ${r.tx}).`;
              })
            }
          >
            Create estate (fee sponsored)
          </button>
          <h2>Or open an existing estate</h2>
          <input placeholder="Contract index" value={openIndex} onChange={(e) => setOpenIndex(e.target.value.trim())} />
          <button disabled={!/^\d+$/.test(openIndex)} onClick={() => choose({ index: openIndex, subindex: "0" })}>
            Open
          </button>
        </section>
      ) : (
        <section>
          <h2>
            Estate &lt;{estate.index},{estate.subindex}&gt; <button onClick={() => { setEstate(undefined); setView(undefined); if (account) localStorage.removeItem(storeKey(account)); }}>Switch</button>
          </h2>
          {view && (
            <p>
              Status {view.status.kind}; last check-in {new Date(view.lastCheckin).toLocaleString()}; {view.items.length} item(s) on-chain holding{" "}
              {formatCcd(view.items.reduce((n, i) => n + BigInt(i.amountMicroCcd), 0n))}.
            </p>
          )}
          {view && !isOwner && <p role="alert">This wallet is not the estate's owner.</p>}

          {isOwner && (
            <>
              <h3>1. Setup fee (x402)</h3>
              {setupPaid ? (
                <p>Paid.</p>
              ) : (
                <button disabled={!!busy} onClick={() => void run("pay", async () => { const r = await paySetupFee(fetchApi, flowWallet, estate, realWaiter); setSetupPaid(true); return `Setup fee paid (transaction ${r.txHash}).`; })}>
                  Pay {config ? formatCcd(config.setupFeeMicroCcd) : "the setup fee"} from this wallet
                </button>
              )}

              <h3>2. Passkey</h3>
              {loggedIn ? (
                <p>Logged in with a passkey.</p>
              ) : (
                <>
                  <button disabled={!!busy} onClick={() => void run("login", async () => { setSession(await loginPasskey(fetchApi, webauthn)); return "Logged in."; })}>
                    Log in with passkey
                  </button>
                  <button disabled={!!busy} onClick={() => void run("register", async () => { setSession(await registerPasskey(fetchApi, flowWallet, webauthn)); return "Passkey added; your wallet signed to link it to this account."; })}>
                    Add a passkey (wallet signs once)
                  </button>
                </>
              )}

              <h3>3. Family map</h3>
              {!setupPaid || !loggedIn ? (
                <p>Pay the setup fee and log in with a passkey to add heirs.</p>
              ) : (
                <>
                  <MapEditor api={fetchApi} estate={estate} items={draft} onAdd={(i) => setDraft([...draft, i])} onRemove={(n) => setDraft(draft.filter((_, k) => k !== n))} />
                  <button
                    disabled={!!busy || draft.length === 0 || view?.status.kind !== "Active"}
                    onClick={() =>
                      void run("save", async () => {
                        const tx = await saveMap(fetchApi, flowWallet, estate, toNewItems(draft), realWaiter);
                        setDraft([]);
                        await refresh(estate);
                        return `Map saved in one transaction (${tx}).`;
                      })
                    }
                  >
                    Save the whole map ({draft.length} item(s), {formatCcd(draft.reduce((n, i) => n + i.amountMicroCcd, 0n))}) with one wallet signature
                  </button>
                </>
              )}

              <h3>4. Check in</h3>
              <button disabled={!!busy || view?.status.kind !== "Active"} onClick={() => void run("checkin", async () => { const tx = await checkIn(fetchApi, flowWallet, estate, realWaiter); await refresh(estate); return `Checked in (${tx}).`; })}>
                Check in (fee sponsored)
              </button>
            </>
          )}
        </section>
      )}

      {busy && <p>Working: confirm in your wallet if it asks, then wait for finalization.</p>}
      {message && <p>{message}</p>}
      {error && <p role="alert">{error}</p>}
    </main>
  );
}
