import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { startAuthentication, startRegistration } from "@simplewebauthn/browser";
import type { WalletStore } from "../wallet/store";
import { useWallet } from "../wallet/useWallet";
import { fetchApi, ok } from "../estate/api";
import { formatCcd } from "../estate/ccd";
import { SponsoredCreateFailed, createWithDeviceKey, loginPasskey, payYear, realWaiter, registerPasskey, saveMap, sessionAccount, withdraw, yearStatus, type AppConfig, type EstateRef, type FlowWallet, type YearStatus } from "../estate/flows";
import { ed25519Supported } from "../heartbeat/deviceKey";
import { MapEditor, commitPending, commitTo, keepPending, toNewItems, type DraftItem } from "./MapEditor";
import { COPY, errorText } from "../copy";
import { Arrow } from "../ui/GetStarted";
import { LetThemKnow, TelegramReminders } from "./LetThemKnow";
import { CheckInPanel, keyStore } from "./CheckInPanel";
import { SectionNav } from "../ui/SectionNav";
import { ShortcutsHelp, type ShortcutsHelpHandle } from "./ShortcutsHelp";
import { useShortcuts } from "./shortcuts";
import { InstallHint } from "../ui/InstallHint";
import { CHECKIN_PRESETS, DEFAULT_ONE_TAP, DurationError, ONE_TAP_MAX, ONE_TAP_MIN, WAITING_PRESETS, choiceMs, presetsFor, validOneTap, type DurationChoice } from "./durations";
import { followLink, navigate, routePath, useRoute, type Step, type View } from "./routes";
import { DurationPicker, StepActions, Stepper, choiceText } from "./Setup";
import { IfBalconStops } from "./IfBalconStops";
import { WithYourWill } from "./WithYourWill";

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
  /** Present only on estates whose contract can name a backup; null when none is named. Read by IfBalconStops. */
  backup?: string | null;
}

/** The setup's choices, kept while the owner moves between its steps. */
interface Plan {
  checkin: DurationChoice;
  waiting: DurationChoice;
  oneTap: string;
}

const webauthn = { startRegistration, startAuthentication };
const storeKey = (account: string) => `balcon:estate:testnet:${account}`;
/** An account address in short form, for the one place it is shown. */
export const shortAddress = (a: string) => (a.length > 14 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a);
const N = COPY.appNav;
const S = COPY.setup;
const viewPath = (view: View) => routePath({ kind: "view", view });
const stepPath = (step: Step) => routePath({ kind: "setup", step });

/** The owner dashboard: a short guided setup the first time, then one view per address. */
export function OwnerPage({ wallet }: { wallet: WalletStore }) {
  const state = useWallet(wallet);
  const route = useRoute();
  const account = state.status === "connected" && state.onTestnet ? state.account : undefined;
  const [config, setConfig] = useState<AppConfig>();
  const [estate, setEstate] = useState<EstateRef>();
  // The account whose saved set has been looked up in this browser.
  const [checkedFor, setCheckedFor] = useState<string>();
  const [view, setView] = useState<EstateJson>();
  const [year, setYear] = useState<YearStatus>();
  const [session, setSession] = useState<string>();
  const [draft, setDraft] = useState<DraftItem[]>([]);
  const [adding, setAdding] = useState(false);
  const [plan, setPlan] = useState<Plan>({ checkin: { kind: "preset", id: "month" }, waiting: { kind: "preset", id: "week" }, oneTap: String(DEFAULT_ONE_TAP) });
  const [busy, setBusy] = useState("");
  // The saved valuable whose CCD the owner is asked to confirm taking back.
  const [withdrawFor, setWithdrawFor] = useState<number>();
  const [progress, setProgress] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [openIndex, setOpenIndex] = useState("");
  const [copied, setCopied] = useState(false);
  // Shown after a Balcon-paid create fails: the owner can pay the network fee instead.
  const [selfPay, setSelfPay] = useState(false);
  const help = useRef<ShortcutsHelpHandle>(null);

  const flowWallet: FlowWallet = {
    account: () => wallet.account(),
    sendSponsored: (tx) => wallet.sendSponsored(tx),
    sendTransfer: (to, micro) => wallet.sendTransfer(to, micro),
    canSendMemo: () => wallet.canSendMemo(),
    sendTransferWithMemo: (to, micro, memo) => wallet.sendTransferWithMemo(to, micro, memo),
    signMessage: (m) => wallet.signMessage(m),
    sendInitContract: (ref, name, params, schema, energy) => wallet.sendInitContract(ref, name, params, schema, energy),
  };

  const run = async (label: string, f: () => Promise<string | void>) => {
    setBusy(label);
    setError("");
    setMessage("");
    try {
      const m = await f();
      if (m) setMessage(m);
    } catch (e) {
      setError(e instanceof DurationError ? COPY.owner.wholeNumber : errorText(e));
    } finally {
      setBusy("");
      setProgress("");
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
    setEstate(saved ? (JSON.parse(saved) as EstateRef) : undefined);
    setCheckedFor(account);
  }, [account]);

  useEffect(() => {
    if (estate) void refresh(estate).catch((e: unknown) => setError(errorText(e)));
  }, [estate, refresh]);

  // /app opens the setup the first time, and Valuables once something is set up.
  // A finished setup's addresses lead to Valuables too.
  useEffect(() => {
    if (!account || checkedFor !== account || busy) return;
    if (route.kind === "home") navigate(estate ? viewPath("valuables") : stepPath("payment"), { replace: true });
    else if (route.kind === "setup" && estate) navigate(viewPath("valuables"), { replace: true });
  }, [route, account, checkedFor, estate, busy]);

  // A message belongs to the screen it was shown on, except where Balcon itself
  // moves on after finishing something (then it reports there).
  const routeKey = route.kind === "view" ? route.view : route.kind === "setup" ? route.step : "home";
  const lastRoute = useRef(routeKey);
  const keepOn = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (lastRoute.current === routeKey) return;
    lastRoute.current = routeKey;
    if (keepOn.current === routeKey) {
      keepOn.current = undefined;
      return;
    }
    setMessage("");
    setError("");
  }, [routeKey]);
  const moveOnTo = (view: View) => {
    keepOn.current = view;
    navigate(viewPath(view));
  };

  const choose = (e: EstateRef, keepDraft = false) => {
    if (account) localStorage.setItem(storeKey(account), JSON.stringify(e));
    setEstate(e);
    setView(undefined);
    if (!keepDraft) setDraft([]);
  };

  useShortcuts((s) => {
    if (s === "help") {
      help.current?.open();
      return true;
    }
    if (route.kind !== "view") return false;
    if (s === "new") {
      if (route.view !== "valuables") navigate(viewPath("valuables"));
      setAdding(true);
      setTimeout(() => document.querySelector<HTMLElement>('[data-shortcut="new"]:not(:disabled)')?.focus(), 50);
      return true;
    }
    const target = document.querySelector<HTMLElement>('[data-shortcut="checkin"]:not(:disabled)');
    if (target) target.click();
    else if (route.view !== "checkin") navigate(viewPath("checkin"));
    else return false;
    return true;
  });

  if (state.status !== "connected") {
    const connecting = state.status === "connecting";
    return (
      <main className="narrow connect">
        <h1>{COPY.owner.title}</h1>
        <p className="lede">{COPY.ownerIntro}</p>
        <p className="connect-tag">{COPY.owner.connectTag}</p>
        <div className="connect-options" aria-busy={connecting}>
          <button className="connect-option" disabled={connecting} onClick={() => void wallet.connect("browser")}>
            <span className="choice-title">{COPY.owner.browserWallet}</span>
            <span className="choice-body">{COPY.owner.browserWalletHint}</span>
            <Arrow />
          </button>
          <button className="connect-option" disabled={connecting} onClick={() => void wallet.connect("walletconnect")}>
            <span className="choice-title">{COPY.owner.mobileWallet}</span>
            <span className="choice-body">{COPY.owner.mobileWalletHint}</span>
            <Arrow />
          </button>
        </div>
        {connecting && (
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

  const isOwner = !!(view && account && view.owner === account);
  const loggedIn = session !== undefined && session === account;
  const owned = !!(estate && view && isOwner);
  const paid = !!year?.active;
  const draftTotal = draft.reduce((n, i) => n + i.amountMicroCcd, 0n);
  const checkinPresets = presetsFor(CHECKIN_PRESETS, config?.network);
  const waitingPresets = presetsFor(WAITING_PRESETS, config?.network);

  const status = (
    <div className="app-status" aria-live="polite">
      {busy && <p role="status">{state.status === "connected" && state.reconnecting ? COPY.walletReconnect : progress || COPY.working}</p>}
      {message && <p>{message}</p>}
      {error && <p role="alert">{error}</p>}
    </div>
  );

  const link = (href: string, text: ReactNode, className = "button") => (
    <a className={className} href={href} onClick={(e) => followLink(e, href)}>
      {text}
    </a>
  );

  const loginButtons = (
    <div className="button-row">
      <button disabled={!!busy} onClick={() => void run("login", async () => { setSession(await loginPasskey(fetchApi, webauthn)); return COPY.owner.loggedInNow; })}>
        {COPY.login}
      </button>
      <button className="secondary" disabled={!!busy} onClick={() => void run("register", async () => { setSession(await registerPasskey(fetchApi, flowWallet, webauthn)); return COPY.owner.passkeyAdded; })}>
        {COPY.addPasskey}
      </button>
    </div>
  );

  const payButton = account && year?.renewOpen && (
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
        : (!loggedIn && wallet.canSendMemo() ? COPY.payFirstWithPasskey : COPY.payFirstYear)(formatCcd(year.dueMicroCcd), formatCcd(year.setupFeeMicroCcd), formatCcd(year.yearlyFeeMicroCcd))}
    </button>
  );

  const saveDraft = (e: EstateRef) =>
    run("save", async () => {
      const committed = await commitPending(draft, commitTo(fetchApi, e, config?.notesPublicKeyHex ?? ""), setDraft);
      const tx = await saveMap(fetchApi, flowWallet, e, toNewItems(committed), realWaiter);
      setDraft([]);
      setAdding(false);
      await refresh(e);
      return COPY.owner.saved(tx);
    });

  const create = (selfPaid = false) =>
    run("create", async () => {
      const R = S.review;
      const oneTap = Number(plan.oneTap);
      if (!validOneTap(oneTap)) throw new Error(S.timing.oneTapRange(ONE_TAP_MIN, ONE_TAP_MAX));
      const settings = { checkinIntervalMs: choiceMs(plan.checkin, checkinPresets), challengePeriodMs: choiceMs(plan.waiting, waitingPresets), maxHeartbeatStreak: oneTap };
      setProgress(R.creating);
      let r: Awaited<ReturnType<typeof createWithDeviceKey>>;
      try {
        r = await createWithDeviceKey(fetchApi, flowWallet, settings, { store: keyStore, supported: await ed25519Supported() }, realWaiter, selfPaid);
      } catch (e) {
        // The wallet could not take a Balcon-paid request: offer the same create with the owner paying the fee.
        if (e instanceof SponsoredCreateFailed) {
          console.warn("sponsored create failed:", e.reason);
          setSelfPay(true);
          return;
        }
        throw e;
      }
      setSelfPay(false);
      choose(r.estate, true);
      const oneTapNote = r.oneTap ? ` ${COPY.createdOneTap}` : "";
      if (draft.length === 0) {
        moveOnTo("valuables");
        return `${R.created(r.estate.index, r.tx)}${oneTapNote}`;
      }
      try {
        setProgress(R.sending);
        const committed = await commitPending(draft, commitTo(fetchApi, r.estate, config?.notesPublicKeyHex ?? ""), setDraft);
        setProgress(R.saving);
        const saveTx = await saveMap(fetchApi, flowWallet, r.estate, toNewItems(committed), realWaiter);
        setDraft([]);
        await refresh(r.estate);
        return `${R.createdSaved(r.estate.index, r.tx, saveTx)}${oneTapNote}`;
      } catch (e) {
        setAdding(true);
        throw new Error(`${R.saveFailed} ${errorText(e)}`);
      } finally {
        moveOnTo("valuables");
      }
    });

  // ---------- First-run setup: one step per screen ----------

  if (route.kind === "setup" || (route.kind === "home" && !estate)) {
    const step: Step = route.kind === "setup" ? route.step : "payment";
    const paymentDone = paid && loggedIn;
    const T = S.timing;
    const R = S.review;
    let body: ReactNode;
    switch (step) {
      case "payment":
        body = (
          <>
            <h1>{S.payment.title}</h1>
            {!year ? (
              <p className="muted">{COPY.loading}</p>
            ) : paid ? (
              <>
                <p className="step-done">{S.payment.paid(new Date(year.paidUntil!).toLocaleDateString())}</p>
                {!loggedIn && (
                  <>
                    <p>{S.payment.loginFirst}</p>
                    {loginButtons}
                  </>
                )}
              </>
            ) : (
              <>
                <p className="lede">{S.payment.lede}</p>
                {year.paidUntil && <p role="status">{COPY.lapsed}</p>}
                {payButton}
              </>
            )}
            <StepActions next={stepPath("timing")} nextDisabled={!paymentDone} />
          </>
        );
        break;
      case "timing":
        body = (
          <>
            <h1>{T.title}</h1>
            <p className="lede">{T.lede}</p>
            <DurationPicker name="checkin" legend={T.checkin} presets={checkinPresets} labels={T.checkinPresets} value={plan.checkin} onChange={(c) => setPlan({ ...plan, checkin: c })} help={config?.network === "testnet" ? T.demoHelp : undefined} />
            <DurationPicker name="waiting" legend={T.waiting} presets={waitingPresets} labels={T.waitingPresets} value={plan.waiting} onChange={(c) => setPlan({ ...plan, waiting: c })} help={COPY.challengePeriodHelp} />
            <details className="advanced">
              <summary>{T.advanced}</summary>
              <label>
                {T.oneTap}
                <input inputMode="numeric" size={3} value={plan.oneTap} onChange={(e) => setPlan({ ...plan, oneTap: e.target.value.trim() })} aria-describedby="one-tap-help" />
              </label>
              <small id="one-tap-help">{T.oneTapHelp}</small>
            </details>
            <StepActions back={stepPath("payment")} next={stepPath("valuables")} />
          </>
        );
        break;
      case "valuables":
        body = (
          <>
            <h1>{S.valuables.title}</h1>
            <p className="lede">{S.valuables.lede}</p>
            <MapEditor commit={keepPending} items={draft} onAdd={(i) => setDraft([...draft, i])} onRemove={(n) => setDraft(draft.filter((_, k) => k !== n))} />
            {draft.length === 0 && <p className="muted">{S.valuables.skip}</p>}
            <StepActions back={stepPath("timing")} next={stepPath("review")} />
          </>
        );
        break;
      case "review":
        body = (
          <>
            <h1>{R.title}</h1>
            <dl className="review">
              <div>
                <dt>{R.payment}</dt>
                <dd>{paid && year?.paidUntil ? COPY.protectedUntil(new Date(year.paidUntil).toLocaleDateString()) : COPY.payFirst}</dd>
                <dd>{link(stepPath("payment"), R.edit, "link")}</dd>
              </div>
              <div>
                <dt>{R.checkin}</dt>
                <dd>{choiceText(plan.checkin, T.checkinPresets, true)}</dd>
                <dd>{link(stepPath("timing"), R.edit, "link")}</dd>
              </div>
              <div>
                <dt>{R.waiting}</dt>
                <dd>{choiceText(plan.waiting, T.waitingPresets, false)}</dd>
                <dd>{link(stepPath("timing"), R.edit, "link")}</dd>
              </div>
              <div>
                <dt>{R.oneTap}</dt>
                <dd>{plan.oneTap}</dd>
                <dd>{link(stepPath("timing"), R.edit, "link")}</dd>
              </div>
              <div>
                <dt>{R.valuables}</dt>
                <dd>
                  {draft.length === 0 ? (
                    R.none
                  ) : (
                    <ul>
                      {draft.map((i) => (
                        <li key={i.commitmentHex}>
                          {i.label}: {i.kind === "Ccd" ? formatCcd(i.amountMicroCcd) : COPY.heldElsewhere}
                        </li>
                      ))}
                    </ul>
                  )}
                </dd>
                <dd>{link(stepPath("valuables"), R.edit, "link")}</dd>
              </div>
            </dl>
            <StepActions back={stepPath("valuables")}>
              <div className="create">
                {selfPay ? (
                  <>
                    <p role="status" className="self-pay-line">{R.selfPayLine}</p>
                    <button disabled={!!busy || !paymentDone} onClick={() => void create(true)}>
                      {R.selfPay}
                    </button>
                  </>
                ) : (
                  <>
                    <button disabled={!!busy || !paymentDone} onClick={() => void create()}>
                      {R.create}
                    </button>
                    <small>{R.feeNote(draft.length, formatCcd(draftTotal))}</small>
                  </>
                )}
              </div>
            </StepActions>
          </>
        );
        break;
    }
    return (
      <main className="setup">
        <p className="setup-title">{S.title}</p>
        <Stepper step={step} done={(s) => (s === "payment" ? paymentDone : s === "valuables" ? draft.length > 0 : s === "timing" ? step === "valuables" || step === "review" : false)} />
        {status}
        <section className="panel setup-step">{body}</section>
        <p className="setup-open">{link(viewPath("settings"), S.openInstead, "link")}</p>
      </main>
    );
  }

  // ---------- The dashboard: one view per address ----------

  const current: View = route.kind === "view" ? route.view : "valuables";
  const startSetup = link(stepPath("payment"), N.startSetup);
  let body: ReactNode;
  switch (current) {
    case "valuables":
      body = (
        <>
          <h1>{COPY.yourValuables}</h1>
          {!estate ? (
            <div className="empty">
              <p>{N.notSetUp}</p>
              {startSetup}
            </div>
          ) : !view ? (
            <p className="muted">{COPY.loading}</p>
          ) : !isOwner ? (
            <p role="alert">{COPY.notOwner}</p>
          ) : (
            <>
              <p className="muted">
                {COPY.settings.number(estate.index)}.{" "}
                {COPY.owner.summary(COPY.status[view.status.kind] ?? view.status.kind, new Date(view.lastCheckin).toLocaleString(), view.items.length, formatCcd(view.items.reduce((n, i) => n + BigInt(i.amountMicroCcd), 0n)))}
              </p>
              {view.items.length > 0 && (
                <ol className="saved-items">
                  {view.items.map((i, n) => (
                    <li key={i.id}>
                      <span>{COPY.valuableOf(n + 1, view.items.length)}</span>
                      <span>{i.kind === "Ccd" ? formatCcd(BigInt(i.amountMicroCcd)) : COPY.heldElsewhere}</span>
                      <span className="muted">{i.released ? N.released : N.saved}</span>
                      {view.status.kind === "Active" && i.kind === "Ccd" && !i.released && BigInt(i.amountMicroCcd) > 0n &&
                        (withdrawFor === i.id ? (
                          <span role="group" aria-label={COPY.withdraw.button} className="withdraw-confirm">
                            <span>{COPY.withdraw.confirm(formatCcd(BigInt(i.amountMicroCcd)))}</span>{" "}
                            <button
                              disabled={!!busy}
                              onClick={() =>
                                void run("withdraw", async () => {
                                  const amount = BigInt(i.amountMicroCcd);
                                  const tx = await withdraw(fetchApi, flowWallet, estate, i.id, amount, realWaiter);
                                  setWithdrawFor(undefined);
                                  await refresh(estate);
                                  return COPY.withdraw.done(formatCcd(amount), tx);
                                })
                              }
                            >
                              {COPY.withdraw.yes}
                            </button>{" "}
                            <button className="secondary" disabled={!!busy} onClick={() => setWithdrawFor(undefined)}>
                              {COPY.withdraw.no}
                            </button>
                          </span>
                        ) : (
                          <button className="secondary small" disabled={!!busy} onClick={() => setWithdrawFor(i.id)}>
                            {COPY.withdraw.button}
                          </button>
                        ))}
                    </li>
                  ))}
                </ol>
              )}
              {!paid ? (
                <p>
                  {year?.paidUntil ? COPY.lapsed : COPY.payFirst} {link(viewPath("payments"), N.toPayments, "link")}
                </p>
              ) : !loggedIn ? (
                <>
                  <p>{COPY.needPasskey}</p>
                  {loginButtons}
                </>
              ) : adding || draft.length > 0 ? (
                <>
                  <MapEditor commit={commitTo(fetchApi, estate, config?.notesPublicKeyHex ?? "")} items={draft} onAdd={(i) => setDraft([...draft, i])} onRemove={(n) => setDraft(draft.filter((_, k) => k !== n))} />
                  {draft.length > 0 && (
                    <button disabled={!!busy || view.status.kind !== "Active"} onClick={() => void saveDraft(estate)}>
                      {COPY.saveAll(draft.length, formatCcd(draftTotal))}
                    </button>
                  )}
                </>
              ) : view.items.length === 0 ? (
                <div className="empty">
                  <p>{N.valuablesEmpty}</p>
                  <button onClick={() => setAdding(true)} data-shortcut="new">
                    {COPY.addValuable}
                  </button>
                </div>
              ) : (
                <button className="secondary" onClick={() => setAdding(true)}>
                  {COPY.addValuable}
                </button>
              )}
            </>
          )}
        </>
      );
      break;
    case "checkin":
      body = (
        <>
          <h1>{COPY.checkInTitle}</h1>
          {owned && estate && view ? (
            <>
              <CheckInPanel estate={estate} view={view} loggedIn={!!session} busy={!!busy} run={run} flowWallet={flowWallet} refresh={() => refresh(estate)} />
              {config?.telegramBot && session && <TelegramReminders api={fetchApi} estate={estate} />}
            </>
          ) : (
            <div className="empty">
              <p>{N.checkinEmpty}</p>
              {!estate && startSetup}
            </div>
          )}
        </>
      );
      break;
    case "heirs":
      body = (
        <>
          <h1>{N.heirsTitle}</h1>
          {owned && estate && view && view.items.length > 0 ? (
            <LetThemKnow api={fetchApi} estate={estate} items={view.items} telegramBot={config?.telegramBot} />
          ) : (
            <div className="empty">
              <p>{N.heirsEmpty}</p>
              {estate ? (
                <a
                  className="button"
                  href={viewPath("valuables")}
                  onClick={(e) => {
                    setAdding(true);
                    followLink(e, viewPath("valuables"));
                  }}
                >
                  {COPY.addValuable}
                </a>
              ) : (
                startSetup
              )}
            </div>
          )}
        </>
      );
      break;
    case "payments":
      body = (
        <>
          <h1>{N.paymentsTitle}</h1>
          {!year ? (
            <p className="muted">{N.paymentsEmpty}</p>
          ) : (
            <>
              {year.active && year.paidUntil && <p>{COPY.protectedUntil(new Date(year.paidUntil).toLocaleDateString())}</p>}
              {!year.active && year.paidUntil && <p role="status">{COPY.lapsed}</p>}
              {!year.paidUntil && <p>{COPY.payFirst}</p>}
              {year.renewOpen && year.paidUntil && <p>{COPY.renewHelp}</p>}
              {payButton}
            </>
          )}
          {config && (
            <p className="muted">
              {COPY.settings.pricing}: {COPY.pricing(formatCcd(config.setupFeeMicroCcd), formatCcd(config.yearlyFeeMicroCcd))}
            </p>
          )}
        </>
      );
      break;
    case "settings":
      body = (
        <>
          <h1>{N.settingsTitle}</h1>
          <section className="setting">
            <h2>{COPY.settings.wallet}</h2>
            <p className="wallet-line">
              <code title={state.account}>{state.account ? shortAddress(state.account) : COPY.owner.noAccount}</code>
              {state.account && (
                <button
                  className="secondary small"
                  aria-label={COPY.settings.copyAddress}
                  onClick={() =>
                    void navigator.clipboard.writeText(state.account!).then(() => {
                      setCopied(true);
                      setTimeout(() => setCopied(false), 2000);
                    })
                  }
                >
                  {copied ? COPY.settings.copied : COPY.settings.copy}
                </button>
              )}
            </p>
            <p className="muted">{state.onTestnet ? COPY.settings.testnetOk : COPY.settings.switchToTestnet}</p>
            <button className="secondary" onClick={() => void wallet.disconnect()}>
              {COPY.disconnect}
            </button>
          </section>
          {paid && (
            <section className="setting">
              <h2>{COPY.passkeyTitle}</h2>
              {loggedIn ? <p>{COPY.loggedIn}</p> : loginButtons}
            </section>
          )}
          {estate && (
            <section className="setting">
              <h2>{COPY.settings.yourSet}</h2>
              <p>{COPY.settings.number(estate.index)}</p>
              <p className="muted">{COPY.settings.numberHelp}</p>
            </section>
          )}
          {estate && view && isOwner && "backup" in view && config && (
            <IfBalconStops estate={estate} view={view} config={config} wallet={flowWallet} busy={!!busy} run={run} refresh={() => refresh(estate)} />
          )}
          {estate && <WithYourWill index={Number(estate.index)} />}
          <section className="setting">
            <h2>{COPY.openTitle}</h2>
            <div className="button-row">
              <input aria-label={COPY.openPlaceholder} placeholder={COPY.openPlaceholder} inputMode="numeric" value={openIndex} onChange={(e) => setOpenIndex(e.target.value.trim())} size={8} />
              <button
                className="secondary"
                disabled={!/^\d+$/.test(openIndex)}
                onClick={() => {
                  choose({ index: openIndex, subindex: "0" });
                  setOpenIndex("");
                  navigate(viewPath("valuables"));
                }}
              >
                {COPY.open}
              </button>
            </div>
          </section>
        </>
      );
      break;
  }

  return (
    <div className="app-shell">
      <SectionNav
        label={N.label}
        current={current}
        onNavigate={followLink}
        items={[
          { id: "valuables", label: N.valuables, icon: "valuables", href: viewPath("valuables") },
          { id: "checkin", label: N.checkin, icon: "checkin", href: viewPath("checkin") },
          { id: "heirs", label: N.heirs, icon: "heirs", href: viewPath("heirs") },
          { id: "payments", label: N.payments, icon: "payments", href: viewPath("payments") },
          { id: "settings", label: N.settings, icon: "settings", href: viewPath("settings") },
        ]}
        footer={
          <button type="button" className="link keys-hint" onClick={() => help.current?.open()}>
            {COPY.shortcuts.hint}
          </button>
        }
      />
      <ShortcutsHelp ref={help} />
      <main className="app-main">
        {status}
        <section className={`panel app-view v-${current}`}>{body}</section>
        <InstallHint />
      </main>
    </div>
  );
}
