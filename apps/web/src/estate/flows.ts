/**
 * Owner and heir flows, independent of React. Every chain action is signed by
 * the user's wallet; the backend only sponsors fees, keeps salts and checks
 * proofs.
 */
import { Transaction } from "@concordium/web-sdk/transactions";
import type { AccountTransactionSignature } from "@concordium/web-sdk";
import type { AuthenticationResponseJSON, PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON, RegistrationResponseJSON } from "@simplewebauthn/browser";
import { ApiError, base64Json, errorCode, ok, type Api } from "./api";
import { CHECK_IN_PARAMETER_HEX, editItemsParameterHex, initParameterHex, setHeartbeatKeyParameterHex, totalMicroCcd, type InitSettings, type NewItem } from "./contract";
import type { CommittedAttribute } from "../commitment";
import { fromHex, looksSecret, sealNote } from "../notes/seal";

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
  setupFeeMicroCcd: string;
  /** Executor's P-256 public key that notes are sealed to (65 bytes, hex). */
  notesPublicKeyHex: string;
}

/** The wallet operations the flows use (WalletStore provides them). */
export interface FlowWallet {
  account(): string;
  sendSponsored(tx: Transaction.Signable): Promise<string>;
  sendTransfer(to: string, microCcd: bigint): Promise<string>;
  signMessage(message: string): Promise<AccountTransactionSignature>;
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
  const { transaction } = ok<{ transaction: unknown }>(await api.post("/api/sponsor", { sender: wallet.account(), ...body }));
  const hash = await wallet.sendSponsored(Transaction.signableFromJSON(transaction));
  return { hash, contract: await waitForTx(api, hash, w) };
}

/** Creates the estate with this backend's executor; the sponsor pays the fee. */
export async function createEstate(api: Api, wallet: FlowWallet, settings: Omit<InitSettings, "executor">, w: Waiter): Promise<{ estate: EstateRef; tx: string }> {
  const config = ok<AppConfig>(await api.get("/api/config"));
  const { hash, contract } = await sponsored(api, wallet, { kind: "init", parameterHex: initParameterHex({ ...settings, executor: config.executor }) }, w);
  if (!contract) throw new FlowError("no-contract-created");
  return { estate: contract, tx: hash };
}

export interface PaymentRequirements {
  scheme: string;
  network: string;
  asset: string;
  amount: string;
  payTo: string;
  maxTimeoutSeconds: number;
  extra: Record<string, unknown>;
}

/**
 * Pays the setup fee over x402: read the 402 requirements, check they are
 * the ones this app expects, send the transfer from the owner's wallet, then
 * retry with the Payment Payload in PAYMENT-SIGNATURE until the backend sees
 * it finalized.
 */
export async function paySetupFee(api: Api, wallet: FlowWallet, estate: EstateRef, w: Waiter): Promise<{ txHash: string; alreadyPaid: boolean }> {
  const path = `/api/estates/${estate.index}/${estate.subindex}/setup`;
  const first = await api.post(path, {});
  if (first.status === 200) return { txHash: (first.body as { txHash: string }).txHash, alreadyPaid: true };
  if (first.status !== 402) throw new ApiError(first.status, errorCode(first.body));
  const config = ok<AppConfig>(await api.get("/api/config"));
  const accepted = (first.body as { accepts: PaymentRequirements[] }).accepts?.[0];
  if (
    !accepted ||
    accepted.scheme !== SCHEME ||
    accepted.network !== TESTNET_CAIP2 ||
    accepted.asset !== "CCD" ||
    accepted.payTo !== config.executor ||
    accepted.amount !== config.setupFeeMicroCcd
  ) {
    throw new FlowError("unexpected-payment-requirements");
  }
  const txHash = await wallet.sendTransfer(accepted.payTo, BigInt(accepted.amount));
  const header = { "PAYMENT-SIGNATURE": base64Json({ x402Version: 2, accepted, payload: { txHash } }) };
  for (let i = 0; i < w.tries; i++) {
    const r = await api.post(path, {}, header);
    if (r.status === 200) return { txHash, alreadyPaid: false };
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
export async function claimItem(
  api: Api,
  idApp: { connectionId(): string; requestPresentationV1(request: unknown): Promise<unknown> },
  estate: EstateRef,
  itemId: number,
  onStep: (step: "anchoring" | "waiting-for-app" | "checking") => void,
): Promise<{ heir: string; requestAnchorTx: string; auditAnchorTx: string; attestTx: string }> {
  onStep("anchoring");
  const { claimId, request } = ok<{ claimId: string; request: unknown }>(
    await api.post("/api/claims/start", { estate, itemId, connectionId: idApp.connectionId() }),
  );
  onStep("waiting-for-app");
  const presentation = await idApp.requestPresentationV1(request);
  onStep("checking");
  return ok(await api.post("/api/claims/complete", { claimId, presentation }));
}
