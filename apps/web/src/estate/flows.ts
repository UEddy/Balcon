/**
 * Owner and heir flows, independent of React. Every chain action is signed by
 * the user's wallet; the backend only sponsors fees, keeps salts and checks
 * proofs.
 */
import { Transaction } from "@concordium/web-sdk/transactions";
import type { AccountTransactionSignature } from "@concordium/web-sdk";
import type { AuthenticationResponseJSON, PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON, RegistrationResponseJSON } from "@simplewebauthn/browser";
import { WalletError } from "../wallet/store";
import { ApiError, base64Json, errorCode, ok, type Api } from "./api";
import { CHECK_IN_PARAMETER_HEX, CONTRACT_NAME, SCHEMA_BASE64, editItemsParameterHex, initParameterHex, initParameterJson, setExecutorsParameterHex, setHeartbeatKeyParameterHex, totalMicroCcd, withdrawParameterHex, type InitSettings, type NewItem } from "./contract";
import type { CommittedAttribute } from "../commitment";
import { fromHex, looksSecret, sealNote } from "../notes/seal";
import { adoptPendingKey, newPendingKey, publicKeyHex, type KeyStore } from "../heartbeat/deviceKey";

export const TESTNET_CAIP2 = "ccd:4221332d34e1694168c2a0c0b3fd0f27";
export const SCHEME = "exact-txhash";

export interface EstateRef {
  index: string;
  subindex: string;
}

export interface AppConfig {
  network: "testnet";
  executor: string;
  moduleRef: string;
  /** One-time fee per owner account, paid with the first year, in microCCD. */
  setupFeeMicroCcd: string;
  /** The yearly fee per owner account, in microCCD. */
  yearlyFeeMicroCcd: string;
  /** Executor's P-256 public key that notes are sealed to (65 bytes, hex). */
  notesPublicKeyHex: string;
  /** The username of Balcon's Telegram bot, or null when Telegram is off. */
  telegramBot?: string | null;
}

/** The wallet operations the flows use (WalletStore provides them). */
export interface FlowWallet {
  account(): string;
  sendSponsored(tx: Transaction.Signable): Promise<string>;
  sendTransfer(to: string, microCcd: bigint): Promise<string>;
  /** True if this wallet can send a transfer with a memo (the browser wallet). */
  canSendMemo(): boolean;
  sendTransferWithMemo(to: string, microCcd: bigint, memo: Uint8Array): Promise<string>;
  signMessage(message: string): Promise<AccountTransactionSignature>;
  /** Creates a contract with the owner paying the network fee (the fallback when a sponsored request fails). */
  sendInitContract?(moduleRefHex: string, initName: string, parameterJson: unknown, moduleSchemaBase64: string, energy: bigint): Promise<string>;
}

export interface Waiter {
  sleep(ms: number): Promise<void>;
  /** How many times to poll before giving up. */
  tries: number;
  intervalMs: number;
}

export const realWaiter: Waiter = { sleep: (ms) => new Promise((r) => setTimeout(r, ms)), tries: 60, intervalMs: 3000 };

type TxStatus = { status: "pending" } | { status: "finalized"; success: true; contract: EstateRef | null } | { status: "finalized"; success: false; rejectReason: string };

export class FlowError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "FlowError";
  }
}

/** Polls the backend until the transaction is finalized; throws if it failed or never finalized. */
export async function waitForTx(api: Api, hash: string, w: Waiter): Promise<EstateRef | null> {
  for (let i = 0; i < w.tries; i++) {
    const s = ok<TxStatus>(await api.get(`/api/tx/${hash}`));
    if (s.status === "finalized") {
      if (!s.success) throw new FlowError(`transaction-rejected: ${s.rejectReason}`);
      return s.contract;
    }
    await w.sleep(w.intervalMs);
  }
  throw new FlowError("not-finalized-in-time");
}

async function sponsored(api: Api, wallet: FlowWallet, body: Record<string, unknown>, w: Waiter) {
  const { transaction, spendId } = ok<{ transaction: unknown; spendId?: string }>(await api.post("/api/sponsor", { sender: wallet.account(), ...body }));
  const hash = await wallet.sendSponsored(Transaction.signableFromJSON(transaction));
  // Lets Balcon count the real fee against its daily cap instead of the maximum. Best effort.
  if (spendId) await api.post("/api/sponsor/submitted", { spendId, txHash: hash }).catch(() => undefined);
  return { hash, contract: await waitForTx(api, hash, w) };
}

/** The sponsored create did not go through (Balcon refused it, or the wallet could not take or send it). The owner can pay the fee instead. */
export class SponsoredCreateFailed extends Error {
  constructor(readonly reason: unknown) {
    super(reason instanceof Error ? reason.message : String(reason));
    this.name = "SponsoredCreateFailed";
  }
}

/** Energy for creating the contract when the owner pays: the same cap Balcon's sponsor uses. */
export const INIT_ENERGY = 30_000n;

/**
 * Creates the estate with this backend's executor. By default the sponsor
 * pays the fee; with selfPaid the owner's wallet sends the same init and pays
 * the network fee itself.
 */
export async function createEstate(api: Api, wallet: FlowWallet, settings: Omit<InitSettings, "executor">, w: Waiter, selfPaid = false): Promise<{ estate: EstateRef; tx: string }> {
  const config = ok<AppConfig>(await api.get("/api/config"));
  const init = { ...settings, executor: config.executor };
  let hash: string;
  let contract: EstateRef | null;
  if (selfPaid) {
    if (!wallet.sendInitContract) throw new FlowError("wallet-cannot-create");
    hash = await wallet.sendInitContract(config.moduleRef, CONTRACT_NAME.value, initParameterJson(init), SCHEMA_BASE64, INIT_ENERGY);
    contract = await waitForTx(api, hash, w);
  } else {
    try {
      ({ hash, contract } = await sponsored(api, wallet, { kind: "init", parameterHex: initParameterHex(init) }, w));
    } catch (e) {
      // The wallet must reconnect first; paying the fee would hit the same refusal.
      if (e instanceof WalletError && e.code === "reconnect") throw e;
      throw new SponsoredCreateFailed(e);
    }
  }
  if (!contract) throw new FlowError("no-contract-created");
  return { estate: contract, tx: hash };
}

/**
 * Creates the estate and, if this browser can keep a device key, sets that
 * key for one-tap check-ins in the same wallet signature. The key is made
 * first under the owner's account and filed under the new contract once init
 * finalizes.
 */
export async function createWithDeviceKey(
  api: Api,
  wallet: FlowWallet,
  settings: Omit<InitSettings, "executor" | "heartbeatKeyHex">,
  keys: { store: KeyStore; supported: boolean },
  w: Waiter,
  selfPaid = false,
): Promise<{ estate: EstateRef; tx: string; oneTap: boolean }> {
  const account = wallet.account();
  const heartbeatKeyHex = keys.supported ? await publicKeyHex(await newPendingKey(keys.store, "testnet", account)) : null;
  const r = await createEstate(api, wallet, { ...settings, heartbeatKeyHex }, w, selfPaid);
  const oneTap = heartbeatKeyHex !== null && (await adoptPendingKey(keys.store, "testnet", account, r.estate));
  return { ...r, oneTap };
}

export interface PaymentRequirements {
  scheme: string;
  network: string;
  asset: string;
  amount: string;
  payTo: string;
  maxTimeoutSeconds: number;
  extra: { setupFeeMicroCcd?: string; yearlyFeeMicroCcd?: string; includesSetupFee?: boolean; [k: string]: unknown };
}

export interface YearStatus {
  paidUntil: string | null;
  active: boolean;
  /** True from 30 days before expiry, and whenever the year is not paid. */
  renewOpen: boolean;
  /** True until the account's first payment: that payment is the setup fee plus one year. */
  includesSetupFee: boolean;
  dueMicroCcd: string;
  setupFeeMicroCcd: string;
  yearlyFeeMicroCcd: string;
}

export async function yearStatus(api: Api, account: string): Promise<YearStatus> {
  return ok<YearStatus>(await api.get(`/api/owners/${account}/year`));
}

/**
 * The memo that links a passkey to the paying account: CBOR text
 * "balcon-passkey:" and SHA-256 of the registration challenge in hex. Same
 * bytes as services/backend/src/auth.ts passkeyMemo.
 */
export async function passkeyMemo(challenge: string, subtle: SubtleCrypto = crypto.subtle): Promise<Uint8Array> {
  const digest = new Uint8Array(await subtle.digest("SHA-256", new TextEncoder().encode(challenge)));
  const text = new TextEncoder().encode("balcon-passkey:" + Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join(""));
  const out = new Uint8Array(2 + text.length);
  out.set([0x78, text.length]);
  out.set(text, 2);
  return out;
}

/** "linked": the payment's memo linked a new passkey and logged in. "not-asked": no passkey went with it. Otherwise the refusal code. */
export type PasskeyLink = "linked" | "not-asked" | string;

/**
 * Pays over x402: the setup fee plus the first year for a new owner, else one year. read the 402 requirements, check they
 * are the ones this app expects, send the transfer from the owner's wallet,
 * then retry with the Payment Payload in PAYMENT-SIGNATURE until the backend
 * sees it finalized. With `webauthn` and a wallet that can send a memo, a
 * passkey is created first and the transfer's memo links it to the account,
 * so paying also logs in. Without memo support the caller adds the passkey
 * with a wallet message signature afterwards.
 */
export async function payYear(api: Api, wallet: FlowWallet, webauthn: BrowserWebAuthn | undefined, w: Waiter): Promise<{ paidUntil: string; txHash: string; passkey: PasskeyLink }> {
  const account = wallet.account();
  const path = `/api/owners/${account}/year`;
  const first = await api.post(path, {});
  if (first.status !== 402) throw new ApiError(first.status, errorCode(first.body));
  const config = ok<AppConfig>(await api.get("/api/config"));
  const status = await yearStatus(api, account);
  const accepted = (first.body as { accepts: PaymentRequirements[] }).accepts?.[0];
  // The first payment is the setup fee plus one year; every later one is one year.
  const due = status.includesSetupFee ? BigInt(config.setupFeeMicroCcd) + BigInt(config.yearlyFeeMicroCcd) : BigInt(config.yearlyFeeMicroCcd);
  if (
    !accepted ||
    accepted.scheme !== SCHEME ||
    accepted.network !== TESTNET_CAIP2 ||
    accepted.asset !== "CCD" ||
    accepted.payTo !== config.executor ||
    accepted.amount !== due.toString() ||
    accepted.extra?.setupFeeMicroCcd !== config.setupFeeMicroCcd ||
    accepted.extra?.yearlyFeeMicroCcd !== config.yearlyFeeMicroCcd ||
    accepted.extra?.includesSetupFee !== status.includesSetupFee
  ) {
    throw new FlowError("unexpected-payment-requirements");
  }

  let txHash: string;
  let body: Record<string, unknown> = {};
  if (webauthn && wallet.canSendMemo()) {
    const { options } = ok<{ options: PublicKeyCredentialCreationOptionsJSON }>(await api.post("/api/auth/register/options", { account }));
    const passkey = await webauthn.startRegistration({ optionsJSON: options });
    txHash = await wallet.sendTransferWithMemo(accepted.payTo, BigInt(accepted.amount), await passkeyMemo(options.challenge));
    body = { passkey };
  } else {
    txHash = await wallet.sendTransfer(accepted.payTo, BigInt(accepted.amount));
  }

  const header = { "PAYMENT-SIGNATURE": base64Json({ x402Version: 2, accepted, payload: { txHash } }) };
  for (let i = 0; i < w.tries; i++) {
    const r = await api.post(path, body, header);
    if (r.status === 200) {
      const b = r.body as { paidUntil: string; passkey?: string };
      return { paidUntil: b.paidUntil, txHash, passkey: b.passkey ?? "not-asked" };
    }
    const code = errorCode(r.body);
    if (r.status !== 402 || code !== "not-finalized") throw new FlowError(`payment-refused: ${code}`);
    await w.sleep(w.intervalMs);
  }
  throw new FlowError("not-finalized-in-time");
}

export interface BrowserWebAuthn {
  startRegistration(o: { optionsJSON: PublicKeyCredentialCreationOptionsJSON }): Promise<RegistrationResponseJSON>;
  startAuthentication(o: { optionsJSON: PublicKeyCredentialRequestOptionsJSON }): Promise<AuthenticationResponseJSON>;
}

/** Adds a passkey for the connected account: the passkey ceremony, then the wallet signs the binding message. */
export async function registerPasskey(api: Api, wallet: FlowWallet, webauthn: BrowserWebAuthn): Promise<string> {
  const { options, walletMessage } = ok<{ options: PublicKeyCredentialCreationOptionsJSON; walletMessage: string }>(
    await api.post("/api/auth/register/options", { account: wallet.account() }),
  );
  const response = await webauthn.startRegistration({ optionsJSON: options });
  const walletSignature = await wallet.signMessage(walletMessage);
  return ok<{ account: string }>(await api.post("/api/auth/register", { response, walletSignature })).account;
}

export async function loginPasskey(api: Api, webauthn: BrowserWebAuthn): Promise<string> {
  const options = ok<PublicKeyCredentialRequestOptionsJSON>(await api.post("/api/auth/login/options", {}));
  const response = await webauthn.startAuthentication({ optionsJSON: options });
  return ok<{ account: string }>(await api.post("/api/auth/login", { response })).account;
}

export async function sessionAccount(api: Api): Promise<string | undefined> {
  const r = await api.get("/api/auth/me");
  return r.status === 200 ? (r.body as { account: string }).account : undefined;
}

/** Commits one heir: the backend draws the salt and returns the commitment. Call only after the owner confirmed the normalised value. */
export async function commitNominee(api: Api, estate: EstateRef, attribute: CommittedAttribute, value: string): Promise<{ commitmentHex: string; normalised: string }> {
  return ok(await api.post(`/api/estates/${estate.index}/${estate.subindex}/nominees`, { attribute, value }));
}

/** A valuable without a note: 32 zero bytes as its sealed hash. */
export const NO_SEALED_NOTE = "00".repeat(32);

/**
 * Seals the owner's note in the browser to the executor's notes key, bound to
 * this network, contract and heir commitment, and stores the sealed bytes on
 * the backend. Returns the hash that goes on-chain. Plaintext never leaves
 * the browser.
 */
export async function sealAndStoreNote(api: Api, notesPublicKeyHex: string, estate: EstateRef, commitmentHex: string, text: string): Promise<string> {
  const reason = looksSecret(text);
  if (reason) throw new FlowError(`note-${reason}`);
  const { sealed, hashHex } = await sealNote(text, notesPublicKeyHex, {
    network: TESTNET_CAIP2,
    index: BigInt(estate.index),
    subindex: BigInt(estate.subindex),
    commitment: fromHex(commitmentHex),
  });
  let bin = "";
  for (const b of sealed) bin += String.fromCharCode(b);
  const r = ok<{ sealedHashHex: string }>(await api.post(`/api/estates/${estate.index}/${estate.subindex}/notes`, { commitmentHex, sealedBase64: btoa(bin) }));
  if (r.sealedHashHex !== hashHex) throw new FlowError("note-hash-mismatch");
  return hashHex;
}

/** Saves the whole map with one editItems call carrying the sum of all CCD amounts. */
export async function saveMap(api: Api, wallet: FlowWallet, estate: EstateRef, items: NewItem[], w: Waiter): Promise<string> {
  if (items.length === 0) throw new FlowError("empty-map");
  const { hash } = await sponsored(
    api,
    wallet,
    { kind: "update", estate, entrypoint: "editItems", parameterHex: editItemsParameterHex(items), amountMicroCcd: totalMicroCcd(items).toString() },
    w,
  );
  return hash;
}

export async function checkIn(api: Api, wallet: FlowWallet, estate: EstateRef, w: Waiter): Promise<string> {
  return (await sponsored(api, wallet, { kind: "update", estate, entrypoint: "checkIn", parameterHex: CHECK_IN_PARAMETER_HEX }, w)).hash;
}

/** Owner's wallet moves CCD from one valuable back to itself. Sponsored; works after a lapsed year too. */
export async function withdraw(api: Api, wallet: FlowWallet, estate: EstateRef, itemId: number, amountMicroCcd: bigint, w: Waiter): Promise<string> {
  return (await sponsored(api, wallet, { kind: "update", estate, entrypoint: "withdraw", parameterHex: withdrawParameterHex(itemId, amountMicroCcd) }, w)).hash;
}

/** Owner's wallet names (or, with null, removes) a backup executor, keeping Balcon as the executor. Sponsored. */
export async function setBackupExecutor(api: Api, wallet: FlowWallet, estate: EstateRef, executor: string, backup: string | null, w: Waiter): Promise<string> {
  return (await sponsored(api, wallet, { kind: "update", estate, entrypoint: "setExecutors", parameterHex: setExecutorsParameterHex(executor, backup) }, w)).hash;
}

/** Owner's wallet sets (or, with null, clears) the device key allowed to send heartbeats. Sponsored. */
export async function setHeartbeatKey(api: Api, wallet: FlowWallet, estate: EstateRef, publicKeyHex: string | null, w: Waiter): Promise<string> {
  const parameterHex = setHeartbeatKeyParameterHex(publicKeyHex);
  return (await sponsored(api, wallet, { kind: "update", estate, entrypoint: "setHeartbeatKey", parameterHex }, w)).hash;
}

/** How far ahead a heartbeat signature expires. The backend accepts at most 10 minutes. */
export const HEARTBEAT_EXPIRY_MS = 5 * 60_000;

/**
 * One-tap check-in: the device key signs the contract's heartbeat message and
 * the backend submits it (after a passkey login). No wallet involved.
 */
export async function sendHeartbeat(
  api: Api,
  estate: EstateRef,
  nonce: bigint,
  sign: (nonce: bigint, expiryMs: bigint) => Promise<string>,
  now: () => number,
  w: Waiter,
): Promise<string> {
  const expiryMs = BigInt(now() + HEARTBEAT_EXPIRY_MS);
  const signatureHex = await sign(nonce, expiryMs);
  const { tx } = ok<{ tx: string }>(await api.post("/api/heartbeat", { estate, nonce: nonce.toString(), expiryMs: expiryMs.toString(), signatureHex }));
  await waitForTx(api, tx, w);
  return tx;
}

/** Heir: the ID app answers the anchored request; the backend checks it and attests on-chain. */
export interface ClaimResult {
  heir: string;
  requestAnchorTx: string;
  auditAnchorTx: string;
  attestTx: string;
  /** Opens this valuable's handover plan once it is released. */
  accessToken?: string;
}

export interface HandoverPlan {
  valuable: string;
  steps: string[];
  letter: { title: string; body: string };
  wording: "model" | "template";
  model: string | null;
  actionLogTx: string | null;
  kind?: "ccd-kept-by-contract" | "held-elsewhere";
  documents: PaperworkDocument[];
}

export type PaperworkDocument = "custodian-letter" | "key-holder-note" | "completion-notice";

export interface PaperworkDraft {
  document: PaperworkDocument;
  title: string;
  body: string;
  wording: "model" | "template";
  model: string | null;
  logHead: string;
}

/** One paperwork draft for a released valuable. */
export async function paperworkDraft(api: Api, token: string, document: PaperworkDocument): Promise<PaperworkDraft> {
  if (!/^[0-9a-f]{64}$/.test(token)) throw new Error("bad-token");
  const d = ok<PaperworkDraft>(await api.post("/api/paperwork", { token, document }));
  if (typeof d.title !== "string" || typeof d.body !== "string") throw new Error("unexpected-answer");
  return d;
}

export interface HeirAnswer {
  answer: string;
  questionSent: string;
  redacted: boolean;
  wording: "model" | "template";
  model: string | null;
  answerHash: string;
  logHead: string;
}

export const QUESTION_MAX = 600;

/** Asks the heir guide one question about a released valuable. */
export async function askHeirGuide(api: Api, token: string, question: string): Promise<HeirAnswer> {
  if (!/^[0-9a-f]{64}$/.test(token)) throw new Error("bad-token");
  const q = question.trim();
  if (!q || q.length > QUESTION_MAX) throw new Error("bad-question");
  const a = ok<HeirAnswer>(await api.post("/api/heir-chat", { token, question: q }));
  if (typeof a.answer !== "string" || typeof a.questionSent !== "string" || !/^[0-9a-f]{64}$/.test(a.answerHash)) throw new Error("unexpected-answer");
  return a;
}

/** The heir's handover plan for one released valuable. The token goes in the body, never in a URL. */
export async function handoverPlan(api: Api, token: string): Promise<HandoverPlan> {
  if (!/^[0-9a-f]{64}$/.test(token)) throw new Error("bad-token");
  const p = ok<HandoverPlan>(await api.post("/api/handover", { token }));
  p.documents = Array.isArray(p.documents) ? p.documents : [];
  if (!Array.isArray(p.steps) || !p.steps.every((s) => typeof s === "string") || typeof p.letter?.title !== "string" || typeof p.letter?.body !== "string") {
    throw new Error("unexpected-answer");
  }
  return p;
}

/** One valuable the heir lookup found; estate numbers stay strings, as in claim links. */
export interface LookupMatch {
  estate: { index: string; subindex: string };
  itemId: number;
  state: "open" | "claimed" | "released";
}

/**
 * "No number? Check with your ID": the same anchored ID app proof as a claim.
 * found: false is the one neutral answer the backend gives in every case where
 * there is nothing to collect yet.
 */
export async function lookupWithId(
  api: Api,
  idApp: { connectionId(): string; requestPresentationV1(request: unknown): Promise<unknown> },
  onStep: (step: "anchoring" | "waiting-for-app" | "looking") => void,
): Promise<{ found: true; matches: LookupMatch[] } | { found: false }> {
  onStep("anchoring");
  const { lookupId, request } = ok<{ lookupId: string; request: unknown }>(await api.post("/api/lookup/start", { connectionId: idApp.connectionId() }));
  onStep("waiting-for-app");
  const presentation = await idApp.requestPresentationV1(request);
  onStep("looking");
  return ok(await api.post("/api/lookup/complete", { lookupId, presentation }));
}

export async function claimItem(
  api: Api,
  idApp: { connectionId(): string; requestPresentationV1(request: unknown): Promise<unknown> },
  estate: EstateRef,
  itemId: number,
  onStep: (step: "anchoring" | "waiting-for-app" | "checking") => void,
): Promise<ClaimResult> {
  onStep("anchoring");
  const { claimId, request } = ok<{ claimId: string; request: unknown }>(
    await api.post("/api/claims/start", { estate, itemId, connectionId: idApp.connectionId() }),
  );
  onStep("waiting-for-app");
  const presentation = await idApp.requestPresentationV1(request);
  onStep("checking");
  return ok(await api.post("/api/claims/complete", { claimId, presentation }));
}

/** What the owner chose for one heir, if they decline. */
export type FallbackChoice = { kind: "backup"; commitmentHex: string } | { kind: "charity"; account: string; label: string } | { kind: "other-heir"; commitmentHex: string };

/** Records the owner's "If they decline" choice; Balcon anchors its hash on testnet. */
export async function setFallback(api: Api, estate: EstateRef, itemCommitmentHex: string, choice: FallbackChoice): Promise<{ recordHash: string }> {
  return ok(await api.post(`/api/estates/${estate.index}/${estate.subindex}/fallbacks`, { itemCommitmentHex, choice }));
}

export interface DeclineResult {
  declined: true;
  requestAnchorTx: string;
  auditAnchorTx: string;
  declineTx: string;
  fallback: FallbackChoice["kind"];
  attestTx?: string;
}

/** Declining takes the same ID proof as claiming, under its own request. */
export async function declineItem(
  api: Api,
  idApp: { connectionId(): string; requestPresentationV1(request: unknown): Promise<unknown> },
  estate: EstateRef,
  itemId: number,
  onStep: (step: "anchoring" | "waiting-for-app" | "checking") => void,
): Promise<DeclineResult> {
  onStep("anchoring");
  const { claimId, request } = ok<{ claimId: string; request: unknown }>(await api.post("/api/declines/start", { estate, itemId, connectionId: idApp.connectionId() }));
  onStep("waiting-for-app");
  const presentation = await idApp.requestPresentationV1(request);
  onStep("checking");
  return ok(await api.post("/api/declines/complete", { claimId, presentation }));
}

export interface ReadyResult {
  ready: true;
  account: string;
  requestAnchorTx: string;
}

/** A ready check: the heir proves their ID matches the owner's record now; nothing is attested or paid. */
export async function readyCheck(
  api: Api,
  idApp: { connectionId(): string; requestPresentationV1(request: unknown): Promise<unknown> },
  estate: EstateRef,
  itemId: number,
  onStep: (step: "anchoring" | "waiting-for-app" | "checking") => void,
): Promise<ReadyResult> {
  onStep("anchoring");
  const { claimId, request } = ok<{ claimId: string; request: unknown }>(await api.post("/api/ready/start", { estate, itemId, connectionId: idApp.connectionId() }));
  onStep("waiting-for-app");
  const presentation = await idApp.requestPresentationV1(request);
  onStep("checking");
  return ok(await api.post("/api/ready/complete", { claimId, presentation }));
}


export interface ReopenResult {
  reopened: true;
  account: string;
  accessToken: string;
  requestAnchorTx: string;
}

/** A claimed valuable, opened from another browser: the heir proves their ID again and this browser gets the handover key. */
export async function reopenItem(
  api: Api,
  idApp: { connectionId(): string; requestPresentationV1(request: unknown): Promise<unknown> },
  estate: EstateRef,
  itemId: number,
  onStep: (step: "anchoring" | "waiting-for-app" | "checking") => void,
): Promise<ReopenResult> {
  onStep("anchoring");
  const { claimId, request } = ok<{ claimId: string; request: unknown }>(await api.post("/api/reopen/start", { estate, itemId, connectionId: idApp.connectionId() }));
  onStep("waiting-for-app");
  const presentation = await idApp.requestPresentationV1(request);
  onStep("checking");
  return ok(await api.post("/api/reopen/complete", { claimId, presentation }));
}
