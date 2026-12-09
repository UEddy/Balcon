/**
 * Balcon backend entry point. Runs on the droplet under systemd, behind Caddy,
 * listening on 127.0.0.1 only.
 * All settings, including both signing keys, come from environment variables.
 */
import { AccountAddress, ModuleReference, signMessage, verifyMessageSignature, type AccountTransactionSignature } from "@concordium/web-sdk";
import * as webauthn from "@simplewebauthn/server";
import { AuthService } from "./auth.js";
import { ClaimService } from "./claims.js";
import { ConfigError, describeConfig, loadConfig } from "./config.js";
import { createApp } from "./http.js";
import { IdTestService } from "./idtest.js";
import { LookupService } from "./lookup.js";
import { CONCORDIUM_TESTNET_CAIP2, handleYearFee, yearStatus } from "./x402.js";
import { yearActive } from "./yearFee.js";
import { estateJson, txJson } from "./reads.js";
import { currentRelease } from "./release.js";
import { NodeChain, SponsorNode, connectNode, signingAccount, txOutcome } from "./node.js";
import { RateLimiter, checkHeartbeat, isBalconModule, planSponsorship } from "./sponsor.js";
import { SETTLE_EVERY_MS, SpendCap, settleReservations } from "./spendCap.js";
import { LOG_ANCHOR_CHECK_MS, anchorLogHead } from "./logAnchor.js";
import { Store } from "./store.js";
import { loadNotesKey, openReleasedNote, pruneNotes } from "./notes.js";
import { GroqModel } from "./groq.js";
import { LivenessWatch } from "./livenessAgent.js";
import { OpenDecider } from "./openDecision.js";
import { handoverPlan, issueAccess } from "./handover.js";
import { paperworkDraft } from "./paperwork.js";
import { heirChat } from "./heirChat.js";
import { TESTNET_REGISTRY_MODULE } from "./agentWallet.js";
import { TOP_UP_CHECK_MS, topUpSponsor } from "./topUp.js";
import { keyProofMessage } from "./escrow.js";
import { AUTO_OPEN_EVERY_MS, openOverdue, pingWhileOpen, servedBy, takeOverWhenQuiet, openedDetail } from "./autoOpen.js";
import { BadgeVerifier, answerStatus, registryClient } from "./a2a.js";
import { NOTIFY_EVERY_MS, notifyPass, pollOnce, telegramClient, telegramLink } from "./telegram.js";
import { FALLBACK_ANCHOR_EVERY_MS, anchorFallbacks, fallbackJson, setFallback, storeDeclines } from "./fallback.js";

const RELEASE_EVERY_MS = 30_000;
const PRUNE_NOTES_EVERY_MS = 3_600_000;

async function main(): Promise<void> {
  let config;
  try {
    config = loadConfig();
  } catch (e) {
    console.error(e instanceof ConfigError ? e.message : "Invalid configuration");
    process.exit(1);
  }
  console.log("Balcon backend starting", describeConfig(config));

  const grpc = connectNode(config);
  const release = currentRelease();
  const executor = signingAccount(config.BALCON_EXECUTOR_ACCOUNT, config.BALCON_EXECUTOR_KEY);
  const sponsorAccount = signingAccount(config.BALCON_SPONSOR_ACCOUNT, config.BALCON_SPONSOR_KEY);
  const store = new Store(config.BALCON_DB_PATH);
  const backfilled = store.backfillOpenedDetails(openedDetail);
  if (backfilled > 0) console.log(`published the record behind ${backfilled} earlier open-claims log rows`);
  // One daily cap for everything Balcon pays: sponsored transactions, opening claims, top-ups and the daily agent log anchor.
  const spendCap = new SpendCap(store, config.BALCON_SPONSOR_DAILY_CAP_MICROCCD);
  const chain = new NodeChain(grpc, executor, (fee, what, tx) => spendCap.reserve(fee, what, tx));
  const sponsor = new SponsorNode(grpc, sponsorAccount, config.BALCON_MODULE_REF, spendCap);
  // Estates of the current module and of earlier Balcon modules are served; new estates use the current one.
  const modules = { moduleRef: config.BALCON_MODULE_REF.toLowerCase(), previousModuleRefs: config.BALCON_PREVIOUS_MODULE_REFS };
  // The owner's "If they decline" choices are anchored on-chain; each fee is reserved against the daily cap.
  let anchoringFallbacks = false;
  const anchorFallbacksNow = async () => {
    if (anchoringFallbacks) return;
    anchoringFallbacks = true;
    try {
      await anchorFallbacks({ store, anchor: (hash) => chain.anchorData(hash, (fee) => spendCap.reserve(fee, "fallback anchor")), log: (line) => console.log(line) });
    } finally {
      anchoringFallbacks = false;
    }
  };
  // Claim and decline starts each anchor a proof request at the executor's cost.
  const claimLimiter = new RateLimiter(10, 300, 3_600_000);
  const claims = new ClaimService(
    chain,
    store,
    config.BALCON_APP_ORIGIN,
    Date.now,
    (estate) => store.watch(estate),
    (estate, itemId, heir) => issueAccess(store, { estate, itemId, heir }, Date.now()),
    {
      ...storeDeclines(store),
      anchor: (hash) => chain.anchorData(hash, (fee) => spendCap.reserve(fee, "decline anchor")),
      logAction: (e) => store.logAction(e),
    },
    (key) => claimLimiter.take(key),
  );
  claims.pendingStore = store.pendingClaims();
  // Heir lookups anchor a request the executor pays for: 120 an hour and 300 a day across everyone.
  const lookupLimiter = new RateLimiter(120, 120, 3_600_000);
  const lookup = new LookupService({
    chain,
    secrets: store,
    resourceId: config.BALCON_APP_ORIGIN,
    limit: () => lookupLimiter.take("lookup"),
    dailyLimit: 300,
    claimant: (estate, item) => claims.claimantOf(estate, item),
    log: (line) => console.log(line),
  });
  const sponsorLimiter = new RateLimiter(30, 1000, 3_600_000);
  // A backup's salt-escrow key proof is asked for rarely, by an operator.
  const escrowProofLimiter = new RateLimiter(30, 30, 3_600_000);
  const heartbeatLimiter = new RateLimiter(6, 500, 3_600_000);
  const openLimiter = new RateLimiter(1, 60, 60_000);
  let registrySchema: Promise<string | undefined> | undefined;

  const idtest = config.BALCON_IDTEST_ENABLED ? new IdTestService(chain, config.BALCON_APP_ORIGIN, config.BALCON_IDTEST_DAILY_LIMIT) : undefined;

  const fees = { setupMicroCcd: config.BALCON_SETUP_FEE_MICROCCD, yearMicroCcd: config.BALCON_YEARLY_FEE_MICROCCD };
  const yearFeeDeps = {
    chain: grpc,
    ledger: store,
    terms: { appOrigin: config.BALCON_APP_ORIGIN, executor: executor.address, fees },
    now: Date.now,
  };
  // Read only by sponsored edits, new estates, and heir or note uploads. Never by
  // check-ins, withdraw, heir claims, attest or release.
  const ownerYearActive = (account: AccountAddress.Type) => yearActive(store, AccountAddress.toBase58(account), Date.now());
  const estateOwner = async (estate: { index: bigint; subindex: bigint }) => {
    if (!isBalconModule(await sponsor.instanceModule(estate), modules)) return undefined;
    return (await sponsor.readEstate(estate)).owner;
  };

  const authLimiter = new RateLimiter(10, 300, 3_600_000);
  const nomineeLimiter = new RateLimiter(60, 2000, 3_600_000);
  const origin = config.BALCON_APP_ORIGIN;
  const auth = new AuthService({
    rpID: new URL(origin).hostname,
    origin,
    store,
    webauthn,
    verifyWallet: async (account, message, signature) =>
      verifyMessageSignature(message, signature as unknown as AccountTransactionSignature, await grpc.getAccountInfo(account)),
    // Registration is limited per Concordium account; login, before any account is known, only globally.
    limit: (key) => authLimiter.take(key),
  });
  // Loaded now so a bad key stops startup; used to open notes only after release.
  const notesKey = await loadNotesKey(config.BALCON_NOTES_KEY).catch(() => {
    console.error("BALCON_NOTES_KEY is not a P-256 private key in PKCS#8 DER, base64 on one line");
    process.exit(1);
  });
  const notesPublicKeyHex = Buffer.from(notesKey.publicRaw).toString("hex");
  const noteLimiter = new RateLimiter(60, 2000, 3_600_000);
  const nominees = {
    estateOwner,
    yearActive: ownerYearActive,
    putSecret: store.putSecret.bind(store),
    limit: (key: string) => nomineeLimiter.take(key),
  };
  const notes = {
    estateOwner,
    yearActive: ownerYearActive,
    knowsCommitment: (estate: { index: bigint; subindex: bigint }, commitment: Uint8Array) => store.get(estate, commitment) !== undefined,
    putNote: (estate: { index: bigint; subindex: bigint }, h: Uint8Array, c: Uint8Array, sealed: Uint8Array) => store.putNote(estate, h, c, sealed),
    limit: (key: string) => noteLimiter.take(key),
  };

  // The model writes wording with placeholders only; without a key, fixed templates are used.
  const model = config.GROQ_API_KEY ? new GroqModel(config.GROQ_API_KEY) : undefined;
  // Per heir account (the token's payout account), never per IP or forwarded header.
  const chatLimiter = new RateLimiter(10, 200, 3_600_000);
  const handoverDeps = {
    access: (h: string) => store.access(h),
    readEstate: (e: { index: bigint; subindex: bigint }) => chain.readEstate(e),
    openNote: (e: { index: bigint; subindex: bigint }, itemId: number, heir: AccountAddress.Type) =>
      openReleasedNote({ network: CONCORDIUM_TESTNET_CAIP2, key: notesKey, readEstate: (x) => chain.readEstate(x), getNote: (x, h) => store.getNote(x, h) }, e, itemId, heir),
    releaseTx: async (e: { index: bigint; subindex: bigint }, itemId: number) => store.itemEvent(e, itemId, "release"),
    ...(model ? { model } : {}),
    anchor: (hash: Uint8Array) => chain.anchorData(hash, (fee) => spendCap.reserve(fee, "handover log")),
    logged: (e: { index: bigint; subindex: bigint }, itemId: number) => store.itemEvent(e, itemId, "handover-log"),
    setLogged: (e: { index: bigint; subindex: bigint }, itemId: number, tx: string) => store.setItemEvent(e, itemId, "handover-log", tx),
    log: (line: string) => console.log(line),
    now: Date.now,
  };

  const fallbackLimiter = new RateLimiter(60, 2000, 3_600_000);
  const telegramLimiter = new RateLimiter(60, 2000, 3_600_000);
  const a2aLimiter = new RateLimiter(30, 600, 3_600_000);
  const badges = new BadgeVerifier(registryClient(config.BALCON_AGENT_REGISTRY_URL));
  const bot = config.BALCON_TELEGRAM_BOT_TOKEN ? telegramClient(config.BALCON_TELEGRAM_BOT_TOKEN) : undefined;
  const app = createApp({
    claims,
    ...(config.BALCON_A2A_FEE_MICROCCD > 0n
      ? {
          a2a: (estate: { index: bigint; subindex: bigint }, badge: string | undefined, payment: string | undefined) =>
            answerStatus(
              {
                terms: { appOrigin: config.BALCON_APP_ORIGIN, executor: executor.address, feeMicroCcd: config.BALCON_A2A_FEE_MICROCCD },
                verifier: badges,
                chain: grpc,
                isBalconEstate: async (e) => isBalconModule(await sponsor.instanceModule(e), modules),
                readEstate: (e) => chain.readEstate(e),
                declined: (e, id) => store.decline(e, id) !== undefined,
                usePayment: (tx, b, amount, at) => store.useA2aPayment(tx, b, amount, at),
                limit: (b) => a2aLimiter.take(b),
                logAction: (e) => store.logAction(e),
                now: Date.now,
              },
              estate,
              badge,
              payment,
            ),
        }
      : {}),
    telegram: {
      link: (account, estate, role, commitmentHex) =>
        telegramLink(
          {
            botUsername: bot ? config.BALCON_TELEGRAM_BOT_USERNAME : undefined,
            estateOwner,
            knowsCommitment: (e, c) => store.get(e, c) !== undefined,
            putToken: (h, t) => store.putTelegramToken(h, t),
            limit: (key) => telegramLimiter.take(key),
            now: Date.now,
          },
          account,
          estate,
          role,
          commitmentHex,
        ),
    },
    escrowKeyProof: async (nonce) => {
      if (!escrowProofLimiter.take("escrow-key-proof")) return { ok: false, reason: "rate-limited" };
      const message = keyProofMessage(CONCORDIUM_TESTNET_CAIP2, notesPublicKeyHex, nonce);
      const signature = await signMessage(executor.address, message, executor.signer);
      return { ok: true, proof: { executor: AccountAddress.toBase58(executor.address), notesPublicKeyHex, signature } };
    },
    agentLog: {
      entries: (from, limit) => store.agentLogEntries(from, limit),
      anchors: () => store.logAnchors(),
    },
    fallbacks: {
      set: (account, estate, body) =>
        setFallback(
          {
            estateOwner,
            executor: executor.address,
            yearActive: ownerYearActive,
            knowsCommitment: (e, c) => store.get(e, c) !== undefined,
            putFallback: (e, c, record, hash, at) => store.putFallback(e, c, record, hash, at),
            anchorSoon: () => void anchorFallbacksNow(),
            limit: (key) => fallbackLimiter.take(key),
            now: Date.now,
          },
          account,
          estate,
          body,
        ),
      list: (estate) => fallbackJson(store.fallbacks(estate)),
    },
    lookup,
    handover: (token) => handoverPlan(handoverDeps, token),
    paperwork: (token, document) => paperworkDraft({ ...handoverDeps, logAction: (e) => store.logAction(e) }, token, document),
    heirChat: (token, question) => heirChat({ ...handoverDeps, logAction: (e) => store.logAction(e), limit: (heir) => chatLimiter.take(heir) }, token, question),
    registrySchema: async () => {
      registrySchema ??= grpc
        .getEmbeddedSchema(ModuleReference.fromHexString(TESTNET_REGISTRY_MODULE))
        .then((s) => (s?.type === "versioned" ? Buffer.from(s.buffer).toString("base64") : undefined))
        .catch((e: unknown) => {
          registrySchema = undefined;
          throw e;
        });
      return registrySchema;
    },
    openClaims: async (estate) => {
      // One attempt per estate a minute, 60 a minute overall: each call can cost the executor a fee.
      if (!openLimiter.take(`${estate.index},${estate.subindex}`)) return { refused: "rate-limited" as const };
      if (!isBalconModule(await sponsor.instanceModule(estate), modules)) return { refused: "not-a-balcon-estate" as const };
      return claims.openClaims(estate);
    },
    reads: {
      config: () => ({
        network: "testnet" as const,
        executor: AccountAddress.toBase58(executor.address),
        moduleRef: config.BALCON_MODULE_REF,
        setupFeeMicroCcd: config.BALCON_SETUP_FEE_MICROCCD.toString(),
        yearlyFeeMicroCcd: config.BALCON_YEARLY_FEE_MICROCCD.toString(),
        notesPublicKeyHex,
        telegramBot: bot ? (config.BALCON_TELEGRAM_BOT_USERNAME ?? null) : null,
        release,
      }),
      estate: async (estate) => {
        if (!isBalconModule(await sponsor.instanceModule(estate), modules)) return undefined;
        return estateJson(estate, await sponsor.readEstate(estate), (itemId) => store.decline(estate, itemId) !== undefined);
      },
      tx: (hash) => txJson(grpc, hash),
    },
    auth,
    nominees,
    notes,
    year: {
      status: (account) => yearStatus(store, account, Date.now(), fees),
      pay: (account, header) => handleYearFee(yearFeeDeps, account, header),
    },
    ...(idtest ? { idtest } : {}),
    sponsor: {
      plan: (req) => planSponsorship(req, { chain: sponsor, ...modules, executor: executor.address, limiter: sponsorLimiter, yearActive: ownerYearActive }),
      sign: (plan, sender: AccountAddress.Type) => sponsor.sponsorPlan(plan, sender),
      submitted: (spendId, txHash) => spendCap.submitted(spendId, txHash),
    },
    heartbeat: {
      check: (req, account) => checkHeartbeat(req, { chain: sponsor, ...modules, limiter: heartbeatLimiter, now: Date.now }, account),
      submit: (req) => sponsor.submitHeartbeat(req.estate, req.nonce, req.expiryMs, new Uint8Array(Buffer.from(req.signatureHex, "hex"))),
    },
  });

  const releaseLoop = setInterval(async () => {
    for (const estate of store.watched()) {
      try {
        for (const done of await claims.releaseDue(estate)) {
          store.setItemEvent(estate, done.itemId, "release", done.tx);
          console.log(`released item ${done.itemId} of <${estate.index},${estate.subindex}>: ${done.tx}`);
        }
        const view = await chain.readEstate(estate);
        if (view.status.kind !== "Challenge") store.unwatch(estate);
      } catch (e) {
        console.error(`release check for <${estate.index},${estate.subindex}> failed: ${(e as Error).message}`);
      }
    }
  }, RELEASE_EVERY_MS);

  const pruneLoop = setInterval(async () => {
    try {
      const n = await pruneNotes({ notesBefore: (t) => store.notesBefore(t), deleteNote: (e, h) => store.deleteNote(e, h), readEstate: (e) => chain.readEstate(e) }, Date.now());
      if (n > 0) console.log(`pruned ${n} unsaved sealed note(s)`);
    } catch (e) {
      console.error(`note pruning failed: ${(e as Error).message}`);
    }
  }, PRUNE_NOTES_EVERY_MS);

  const logAnchorDeps = {
    head: () => store.agentLogHead(),
    last: () => store.lastLogAnchor(),
    anchor: (hash: Uint8Array, reserve: (fee: bigint) => void) => chain.anchorData(hash, reserve),
    reserve: (fee: bigint, what: string) => spendCap.reserve(fee, what),
    record: (a: { day: string; seq: number; chainHash: string; txHash: string; at: number }) => store.setLogAnchor(a),
    now: Date.now,
    log: (line: string) => console.log(line),
  };
  const fallbackAnchorLoop = setInterval(() => void anchorFallbacksNow(), FALLBACK_ANCHOR_EVERY_MS);
  // Each reserved fee is replaced by what the transaction really cost, or returned if it never landed.
  let settling = false;
  const settleLoop = setInterval(async () => {
    if (settling) return;
    settling = true;
    try {
      await settleReservations({
        cap: spendCap,
        ledger: store,
        outcome: (hash) => txOutcome(grpc, hash),
        nextNonce: async (account) => (await grpc.getNextAccountNonce(AccountAddress.fromBase58(account))).nonce.value,
        sponsor: AccountAddress.toBase58(sponsorAccount.address),
        log: (line) => console.log(line),
        now: Date.now,
      });
    } finally {
      settling = false;
    }
  }, SETTLE_EVERY_MS);
  const logAnchorLoop = setInterval(() => void anchorLogHead(logAnchorDeps), LOG_ANCHOR_CHECK_MS);

  // Once a deadline has passed the agent decides, within a bounded grace, when to open claims itself (openDecision.ts).
  const openDecider = new OpenDecider({
    ownerNonce: async (owner) => (await grpc.getNextAccountNonce(owner)).nonce.value,
    ownerOnTelegram: (e) => store.telegramChats({ role: "owner", estate: e }).length > 0,
    ...(model ? { model } : {}),
    logAction: (e) => store.logAction(e),
    log: (line) => console.log(line),
    now: Date.now,
    loadMemory: (e) => store.openMemory(e),
    saveMemory: (e, m) => store.setOpenMemory(e, m),
  });
  // The agent opens claims itself once a check-in deadline has passed; the heir's button stays as a fallback.
  let opening = false;
  const autoOpenLoop = setInterval(async () => {
    if (opening) return;
    opening = true;
    try {
      await openOverdue({
        decider: openDecider,
        estates: () => store.knownEstates(),
        isBalconEstate: async (e) => isBalconModule(await sponsor.instanceModule(e), modules),
        readEstate: (e) => chain.readEstate(e),
        limit: (e) => openLimiter.take(`${e.index},${e.subindex}`),
        executor: AccountAddress.toBase58(executor.address),
        opened: (e, deadline) => store.openedClaims(e, deadline),
        open: (e) => chain.openChallenge(e),
        record: (e, deadline, tx) => store.setOpenedClaims(e, deadline, tx),
        watch: (e) => store.watch(e),
        logAction: (e) => store.logAction(e),
        log: (line) => console.log(line),
        now: Date.now,
      });
      await pingWhileOpen({
        estates: () => store.knownEstates(),
        isBalconEstate: async (e) => isBalconModule(await sponsor.instanceModule(e), modules),
        readEstate: (e) => chain.readEstate(e),
        executor: AccountAddress.toBase58(executor.address),
        ping: (e) => chain.executorPing(e),
        log: (line) => console.log(line),
        now: Date.now,
      });
      // Run by an owner's backup executor with the estate's escrowed salts, this backend takes over once Balcon has gone quiet.
      await takeOverWhenQuiet({
        estates: () => store.knownEstates(),
        isBalconEstate: async (e) => isBalconModule(await sponsor.instanceModule(e), modules),
        readEstate: (e) => chain.readEstate(e),
        executor: AccountAddress.toBase58(executor.address),
        takeOver: (e) => chain.takeOver(e),
        watch: (e) => store.watch(e),
        logAction: (e) => store.logAction(e),
        log: (line) => console.log(line),
        now: Date.now,
      });
    } finally {
      opening = false;
    }
  }, AUTO_OPEN_EVERY_MS);

  // Balcon earns fees over x402 and pays its own costs, including sponsoring.
  const topUpSettings =
    config.BALCON_SPONSOR_TOP_UP_BELOW_MICROCCD !== undefined && config.BALCON_SPONSOR_TOP_UP_MICROCCD !== undefined
      ? { belowMicroCcd: config.BALCON_SPONSOR_TOP_UP_BELOW_MICROCCD, amountMicroCcd: config.BALCON_SPONSOR_TOP_UP_MICROCCD, dailyCapMicroCcd: config.BALCON_SPONSOR_DAILY_CAP_MICROCCD }
      : undefined;
  const topUpCheck = () =>
    topUpSettings &&
    topUpSponsor({
      settings: topUpSettings,
      sponsorBalance: () => chain.availableBalance(sponsorAccount.address),
      executorBalance: () => chain.availableBalance(executor.address),
      feesEarned: () => store.feesEarned(),
      toppedUp: (day) => store.toppedUp(day),
      send: (amount, reserve, submitted) => chain.transfer(sponsorAccount.address, amount, reserve, submitted),
      reserve: (fee, what) => spendCap.reserve(fee, what),
      record: (t) => store.recordTopUp(t),
      logAction: (e) => store.logAction(e),
      log: (line) => console.log(line),
      now: Date.now,
    });
  const topUpLoop = topUpSettings ? setInterval(() => void topUpCheck(), TOP_UP_CHECK_MS) : undefined;
  if (!topUpSettings) console.log("sponsor top-ups are off: BALCON_SPONSOR_TOP_UP_BELOW_MICROCCD is not set");

  // Telegram: long polling for /start and /stop, and a pass that sends what is due.
  let running = true;
  let notifying = false;
  const liveness = new LivenessWatch({
    ownerNonce: async (owner) => (await grpc.getNextAccountNonce(owner)).nonce.value,
    ...(model ? { model } : {}),
    logAction: (e) => store.logAction(e),
    log: (line) => console.log(line),
    now: Date.now,
    loadMemory: (e) => store.livenessMemory(e),
    saveMemory: (e, m) => store.setLivenessMemory(e, m),
    sharedBaseline: (e, checkinAt) => openDecider.baseline(e, checkinAt),
  });
  const notifyLoop = bot
    ? setInterval(async () => {
        if (notifying) return;
        notifying = true;
        try {
          await notifyPass({
            client: bot,
            origin: config.BALCON_APP_ORIGIN,
            estates: () => store.telegramEstates(),
            isBalconEstate: async (e) => isBalconModule(await sponsor.instanceModule(e), modules),
            readEstate: (e) => chain.readEstate(e),
            claimant: (e, item) => claims.claimantOf(e, item),
            chats: (slot) => store.telegramChats(slot),
            mark: (key, at) => store.markTelegramSent(key, at),
            unmark: (key) => store.unmarkTelegramSent(key),
            log: (line) => console.log(line),
            now: Date.now,
            // Reminders are timed only for estates Balcon still serves, as for opening claims.
            liveness: (e, view) => (servedBy(view, AccountAddress.toBase58(executor.address)) ? liveness.look(e, view) : Promise.resolve(undefined)),
          });
        } finally {
          notifying = false;
        }
      }, NOTIFY_EVERY_MS)
    : undefined;
  if (bot) {
    void (async () => {
      const botDeps = {
        client: bot,
        takeToken: (h: string, now: number) => store.takeTelegramToken(h, now),
        link: (slot: Parameters<typeof store.linkTelegramChat>[0], chatId: string) => store.linkTelegramChat(slot, chatId),
        unlink: (chatId: string) => store.unlinkTelegramChat(chatId),
        log: (line: string) => console.log(line),
        now: Date.now,
      };
      // getUpdates does not work while a webhook is set.
      await bot.call("deleteWebhook", {}).catch((e: unknown) => console.error((e as Error).message));
      let offset = 0;
      while (running) {
        try {
          offset = await pollOnce(botDeps, offset);
        } catch (e) {
          console.error(`telegram polling: ${(e as Error).message}`);
          await new Promise((r) => setTimeout(r, 5_000));
        }
      }
    })();
  } else console.log("telegram is off: BALCON_TELEGRAM_BOT_TOKEN is not set");

  const server = app.listen(config.BALCON_HTTP_PORT, "127.0.0.1", () => console.log(`listening on 127.0.0.1:${config.BALCON_HTTP_PORT}`));
  const stop = () => {
    clearInterval(releaseLoop);
    clearInterval(pruneLoop);
    clearInterval(logAnchorLoop);
    clearInterval(settleLoop);
    clearInterval(fallbackAnchorLoop);
    clearInterval(autoOpenLoop);
    if (topUpLoop) clearInterval(topUpLoop);
    if (notifyLoop) clearInterval(notifyLoop);
    running = false;
    server.close(() => {
      store.close();
      process.exit(0);
    });
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}

void main();
