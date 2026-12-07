import { useCallback, useEffect, useRef, useState } from "react";
import { startAuthentication, startRegistration } from "@simplewebauthn/browser";
import type { WalletStore } from "../wallet/store";
import { useWallet } from "../wallet/useWallet";
import { fetchApi, ok } from "../estate/api";
import { formatCcd } from "../estate/ccd";
import { createWithDeviceKey, loginPasskey, payYear, realWaiter, registerPasskey, saveMap, sessionAccount, yearStatus, type AppConfig, type EstateRef, type FlowWallet, type YearStatus } from "../estate/flows";
import { ed25519Supported } from "../heartbeat/deviceKey";
import { MapEditor, toNewItems, type DraftItem } from "./MapEditor";
import { COPY, errorText } from "../copy";
import { Arrow } from "../ui/GetStarted";
import { LetThemKnow, TelegramReminders } from "./LetThemKnow";
import { CheckInPanel, keyStore } from "./CheckInPanel";
import { SectionNav } from "../ui/SectionNav";
import { ShortcutsHelp, type ShortcutsHelpHandle } from "./ShortcutsHelp";
import { useShortcuts } from "./shortcuts";
import { InstallHint } from "../ui/InstallHint";

export interface EstateJson {
  owner: string;
  status: { kind: string; since?: string };
  lastCheckin: string;
  checkinIntervalMs: string;
  challengePeriodMs: string;
  items: { id: number; kind: string; amountMicroCcd: string; nomineeCommitmentHex: string; attestation: unknown; released: boolean }[];
  heartbeatKeyHex: string | null;
  heartbeatNonce: string;
  heartbeatStreak: number;
  maxHeartbeatStreak: number;
}

type DurationUnit = keyof typeof UNIT_MS;
/** Durations can be set in minutes for the testnet demo (3-minute check-ins, 2-minute waiting period). */
const UNIT_MS = { minutes: 60_000n, hours: 3_600_000n, days: 86_400_000n } as const;
const durationMs = (value: string, unit: DurationUnit) => {
  if (!/^\d{1,6}$/.test(value) || Number(value) < 1) throw new Error(COPY.owner.wholeNumber);
  return BigInt(value) * UNIT_MS[unit];
};
const unitSelect = (value: DurationUnit, onChange: (u: DurationUnit) => void, label: string) => (
  <select value={value} onChange={(e) => onChange(e.target.value as DurationUnit)} aria-label={label}>
    {(Object.keys(UNIT_MS) as DurationUnit[]).map((u) => (
      <option key={u} value={u}>
        {COPY.units[u]}
      </option>
    ))}
  </select>
);
const webauthn = { startRegistration, startAuthentication };
const storeKey = (account: string) => `balcon:estate:testnet:${account}`;

/** The owner dashboard. */
export function OwnerPage({ wallet }: { wallet: WalletStore }) {
  const state = useWallet(wallet);
  const account = state.status === "connected" && state.onTestnet ? state.account : undefined;
  const [config, setConfig] = useState<AppConfig>();
  const [estate, setEstate] = useState<EstateRef>();
  const [view, setView] = useState<EstateJson>();
  const [year, setYear] = useState<YearStatus>();
  const [session, setSession] = useState<string>();
  const [draft, setDraft] = useState<DraftItem[]>([]);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [days, setDays] = useState({ checkin: "30", checkinUnit: "days" as DurationUnit, challenge: "7", challengeUnit: "days" as DurationUnit, streak: "3" });
  const help = useRef<ShortcutsHelpHandle>(null);
  useShortcuts((s) => {
    if (s === "help") {
      help.current?.open();
      return true;
    }
    const target = document.querySelector<HTMLElement>(`[data-shortcut="${s}"]:not(:disabled)`);
    if (!target) return false;
    target.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    if (s === "checkin") target.click();
    else target.focus({ preventScroll: true });
    return true;
  });
  const [openIndex, setOpenIndex] = useState("");

  const flowWallet: FlowWallet = {
    account: () => wallet.account(),
    sendSponsored: (tx) => wallet.sendSponsored(tx),
    sendTransfer: (to, micro) => wallet.sendTransfer(to, micro),
    canSendMemo: () => wallet.canSendMemo(),
    sendTransferWithMemo: (to, micro, memo) => wallet.sendTransferWithMemo(to, micro, memo),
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
      setError(errorText(e));
    } finally {
      setBusy("");
    }
  };

  const refresh = useCallback(async (e: EstateRef) => {
    setView(ok<EstateJson>(await fetchApi.get(`/api/estates/${e.index}/${e.subindex}`)));
  }, []);

  const refreshYear = useCallback(async (a: string) => setYear(await yearStatus(fetchApi, a)), []);

  useEffect(() => {
    if (account) void refreshYear(account).catch((e: unknown) => setError(errorText(e)));
  }, [account, refreshYear]);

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
    if (estate) void refresh(estate).catch((e: unknown) => setError(errorText(e)));
  }, [estate, refresh]);

  const choose = (e: EstateRef) => {
    if (account) localStorage.setItem(storeKey(account), JSON.stringify(e));
    setEstate(e);
    setDraft([]);
  };

  if (state.status !== "connected") {
    const busy = state.status === "connecting";
    return (
      <main className="narrow connect">
        <h1>{COPY.owner.title}</h1>
        <p className="lede">{COPY.ownerIntro}</p>
        <p className="connect-tag">{COPY.owner.connectTag}</p>
        <div className="connect-options" aria-busy={busy}>
          <button className="connect-option" disabled={busy} onClick={() => void wallet.connect("browser")}>
            <span className="choice-title">{COPY.owner.browserWallet}</span>
            <span className="choice-body">{COPY.owner.browserWalletHint}</span>
            <Arrow />
          </button>
          <button className="connect-option" disabled={busy} onClick={() => void wallet.connect("walletconnect")}>
            <span className="choice-title">{COPY.owner.mobileWallet}</span>
            <span className="choice-body">{COPY.owner.mobileWalletHint}</span>
            <Arrow />
          </button>
        </div>
        {busy && (
          <p className="connect-status" role="status">
            {COPY.owner.connecting}
          </p>
        )}
        {state.status === "error" && <p role="alert">{state.message}</p>}
        <a className="connect-heir" href="/heir">
          <span className="choice-tag">{COPY.owner.heirTag}</span>
          <span className="choice-title">{COPY.heirLink}</span>
          <span className="choice-body">{COPY.owner.heirHint}</span>
          <Arrow />
        </a>
        <InstallHint />
      </main>
    );
  }

  const isOwner = view && account && view.owner === account;
  const loggedIn = session !== undefined && session === account;
  const N = COPY.appNav;
  const owned = !!(estate && view && isOwner);

  return (
    <div className="app-shell">
      <SectionNav
        label={N.label}
        items={[
          { id: "valuables", label: N.valuables, icon: "valuables" },
          { id: "checkin", label: N.checkin, icon: "checkin" },
          { id: "heirs", label: N.heirs, icon: "heirs" },
          { id: "payments", label: N.payments, icon: "payments" },
          { id: "settings", label: N.settings, icon: "settings" },
        ]}
        footer={
          <button type="button" className="link keys-hint" onClick={() => help.current?.open()}>
            {COPY.shortcuts.hint}
          </button>
        }
      />
      <ShortcutsHelp ref={help} />
      <main className="app-main">
        <h1>{COPY.owner.title}</h1>
        <div className="app-status" aria-live="polite">
          {busy && <p>{COPY.working}</p>}
          {message && <p>{message}</p>}
          {error && <p role="alert">{error}</p>}
        </div>

        <div className="app-grid">
          <section id="valuables" className="panel p-valuables">
            {!estate ? (
              <>
                <h2>{COPY.createTitle}</h2>
                {!year?.active && (
                  <p>
                    {COPY.payFirst} <a href="#payments">{N.toPayments}</a>
                  </p>
                )}
                <label>
                  {COPY.checkinEvery} <input value={days.checkin} onChange={(e) => setDays({ ...days, checkin: e.target.value })} size={4} /> {unitSelect(days.checkinUnit, (u) => setDays({ ...days, checkinUnit: u }), COPY.checkinEvery)}
                </label>
                <label>
                  {COPY.challengePeriod} <input value={days.challenge} onChange={(e) => setDays({ ...days, challenge: e.target.value })} size={4} aria-describedby="waiting-help" /> {unitSelect(days.challengeUnit, (u) => setDays({ ...days, challengeUnit: u }), COPY.challengePeriod)}
                </label>
                <small id="waiting-help">{COPY.challengePeriodHelp}</small>
                <label>
                  {COPY.streakCap} <input value={days.streak} onChange={(e) => setDays({ ...days, streak: e.target.value })} size={3} />
                </label>
                <button
                  disabled={!!busy || !account || !year?.active}
                  onClick={() =>
                    void run("create", async () => {
                      const settings = { checkinIntervalMs: durationMs(days.checkin, days.checkinUnit), challengePeriodMs: durationMs(days.challenge, days.challengeUnit), maxHeartbeatStreak: Number(days.streak) };
                      const r = await createWithDeviceKey(fetchApi, flowWallet, settings, { store: keyStore, supported: await ed25519Supported() }, realWaiter);
                      choose(r.estate);
                      return COPY.owner.setUp(r.estate.index, r.tx, r.oneTap ? COPY.createdOneTap : "");
                    })
                  }
                >
                  {COPY.create}
                </button>
                <h2>{COPY.openTitle}</h2>
                <input placeholder={COPY.openPlaceholder} value={openIndex} onChange={(e) => setOpenIndex(e.target.value.trim())} />
                <button disabled={!/^\d+$/.test(openIndex)} onClick={() => choose({ index: openIndex, subindex: "0" })}>
                  {COPY.open}
                </button>
              </>
            ) : (
              <>
                <h2>
                  {COPY.yourValuables} {COPY.owner.number(estate.index)} <button className="secondary" onClick={() => { setEstate(undefined); setView(undefined); if (account) localStorage.removeItem(storeKey(account)); }}>{COPY.switchSet}</button>
                </h2>
                {view && (
                  <p>
                    {COPY.owner.summary(
                      COPY.status[view.status.kind] ?? view.status.kind,
                      new Date(view.lastCheckin).toLocaleString(),
                      view.items.length,
                      formatCcd(view.items.reduce((n, i) => n + BigInt(i.amountMicroCcd), 0n)),
                    )}
                  </p>
                )}
                {view && !isOwner && <p role="alert">{COPY.notOwner}</p>}
                {isOwner && (
                  <>
                    {!year?.active ? (
                      <p>{year?.paidUntil ? COPY.lapsed : COPY.payFirst}</p>
                    ) : !loggedIn ? (
                      <p>{COPY.needPasskey}</p>
                    ) : (
                      <>
                        <MapEditor api={fetchApi} estate={estate} notesPublicKeyHex={config?.notesPublicKeyHex ?? ""} items={draft} onAdd={(i) => setDraft([...draft, i])} onRemove={(n) => setDraft(draft.filter((_, k) => k !== n))} />
                        <button
                          disabled={!!busy || draft.length === 0 || view?.status.kind !== "Active"}
                          onClick={() =>
                            void run("save", async () => {
                              const tx = await saveMap(fetchApi, flowWallet, estate, toNewItems(draft), realWaiter);
                              setDraft([]);
                              await refresh(estate);
                              return COPY.owner.saved(tx);
                            })
                          }
                        >
                          {COPY.saveAll(draft.length, formatCcd(draft.reduce((n, i) => n + i.amountMicroCcd, 0n)))}
                        </button>
                      </>
                    )}
                  </>
                )}
              </>
            )}
          </section>

          <section id="checkin" className="panel p-checkin">
            <h2>{COPY.checkInTitle}</h2>
            {owned && estate && view ? (
              <>
                <CheckInPanel estate={estate} view={view} loggedIn={!!session} busy={!!busy} run={run} flowWallet={flowWallet} refresh={() => refresh(estate)} />
                {config?.telegramBot && session && <TelegramReminders api={fetchApi} estate={estate} />}
              </>
            ) : (
              <p className="muted">{N.checkinEmpty}</p>
            )}
          </section>

          <section id="heirs" className="panel p-heirs">
            <h2>{N.heirsTitle}</h2>
            {owned && estate && view && view.items.length > 0 ? <LetThemKnow api={fetchApi} estate={estate} items={view.items} telegramBot={config?.telegramBot} /> : <p className="muted">{N.heirsEmpty}</p>}
          </section>

          <section id="payments" className="panel p-payments">
            {account && year ? (
              <>
                <h2>{N.paymentsTitle}</h2>
                {year.active && year.paidUntil && <p>{COPY.protectedUntil(new Date(year.paidUntil).toLocaleDateString())}</p>}
                {!year.active && year.paidUntil && <p role="status">{COPY.lapsed}</p>}
                {!year.paidUntil && <p>{COPY.payFirst}</p>}
                {year.renewOpen && (
                  <>
                    {year.paidUntil && <p>{COPY.renewHelp}</p>}
                    <button
                      disabled={!!busy}
                      onClick={() =>
                        void run("pay", async () => {
                          const r = await payYear(fetchApi, flowWallet, loggedIn ? undefined : webauthn, realWaiter);
                          await refreshYear(account);
                          if (r.passkey === "linked") {
                            setSession(account);
                          } else if (!loggedIn) {
                            // Wallets without memo support link the passkey with a message signature instead.
                            setSession(await registerPasskey(fetchApi, flowWallet, webauthn));
                          }
                          return COPY.owner.paid(COPY.protectedUntil(new Date(r.paidUntil).toLocaleDateString()), r.txHash);
                        })
                      }
                    >
                      {!year.includesSetupFee
                        ? COPY.renew(formatCcd(year.yearlyFeeMicroCcd))
                        : (!loggedIn && wallet.canSendMemo() ? COPY.payFirstWithPasskey : COPY.payFirstYear)(
                            formatCcd(year.dueMicroCcd),
                            formatCcd(year.setupFeeMicroCcd),
                            formatCcd(year.yearlyFeeMicroCcd),
                          )}
                    </button>
                  </>
                )}
              </>
            ) : (
              <>
                <h2>{N.paymentsTitle}</h2>
                <p className="muted">{N.paymentsEmpty}</p>
              </>
            )}
          </section>

          <section id="settings" className="panel p-settings">
            <h2>{N.settingsTitle}</h2>
            <p>
              {COPY.owner.account} <code>{state.account ?? COPY.owner.noAccount}</code> {state.onTestnet ? COPY.owner.onTestnet : COPY.owner.switchToTestnet}{" "}
              <button className="secondary" onClick={() => void wallet.disconnect()}>
                {COPY.disconnect}
              </button>
            </p>
            {config && (
              <p>
                {COPY.owner.executor} <code>{config.executor}</code>. {COPY.pricing(formatCcd(config.setupFeeMicroCcd), formatCcd(config.yearlyFeeMicroCcd))}
              </p>
            )}
            {owned && (
              <>
                <h3>{COPY.passkeyTitle}</h3>
                    {loggedIn ? (
                      <p>{COPY.loggedIn}</p>
                    ) : (
                      <>
                        <button disabled={!!busy} onClick={() => void run("login", async () => { setSession(await loginPasskey(fetchApi, webauthn)); return COPY.owner.loggedInNow; })}>
                          {COPY.login}
                        </button>
                        <button disabled={!!busy} onClick={() => void run("register", async () => { setSession(await registerPasskey(fetchApi, flowWallet, webauthn)); return COPY.owner.passkeyAdded; })}>
                          {COPY.addPasskey}
                        </button>
                </>
              )}
              </>
            )}
          </section>
        </div>
        <InstallHint />
      </main>
    </div>
  );
}
