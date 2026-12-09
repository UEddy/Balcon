/**
 * The real chain adapter: a gRPC connection to a Concordium testnet node and
 * the executor account, whose key comes only from the environment.
 *
 * Every executor transaction goes through one queue, so nonces never collide,
 * and counts only once the node reports it finalized and successful.
 */
import {
  convertEnergyToMicroCcd,
  AccountAddress,
  AccountCredentialDID,
  CcdAmount,
  ContractAddress,
  ContractName,
  InitName,
  ModuleReference,
  Parameter,
  CredentialRegistrationId,
  DataBlob,
  Energy,
  EntrypointName,
  IdentityProviderDID,
  ReceiveName,
  ReturnValue,
  TransactionExpiry,
  TransactionHash,
  TransactionKindString,
  TransactionStatusEnum,
  TransactionSummaryType,
  VerifiablePresentationV1,
  VerificationAuditRecordV1,
  VerificationRequestV1,
  VerifiableCredentialV1,
  buildBasicAccountSigner,
  isKnown,
  type AccountSigner,
  type BlockItemSummaryInBlock,
  type ConcordiumGRPCClient,
} from "@concordium/web-sdk";
import { ConcordiumGRPCNodeClient } from "@concordium/web-sdk/nodejs";
import { Payload, Transaction } from "@concordium/web-sdk/transactions";
import { credentials } from "@grpc/grpc-js";
import type { CheckedCredential, ClaimChain, EstateRef, PresentationCheck } from "./claims.js";
import type { CommittedAttribute } from "./commitment.js";
import type { Config } from "./config.js";
import { CONTRACT_NAME, attestClaimParameter, decodeView, heartbeatParameter, releaseParameter, type EstateView } from "./contract.js";
import { HEARTBEAT_ENERGY, type SponsorChain, type SponsorPlan } from "./sponsor.js";
import type { ChainReader } from "./yearFee.js";
import { TX_EXPIRY_MS, type Spend, type SpendCap, type TxOutcome } from "./spendCap.js";

const NETWORK = "Testnet" as const;
const FINALIZATION_TIMEOUT_MS = 120_000;
const UPDATE_ENERGY = Energy.create(30_000n);

export function connectNode(config: Config): ConcordiumGRPCClient {
  return new ConcordiumGRPCNodeClient(config.BALCON_NODE_HOST, config.BALCON_NODE_PORT, credentials.createSsl(), {
    timeout: 15_000,
  });
}

/** Account and signer for a key held in an environment variable. */
export interface SigningAccount {
  address: AccountAddress.Type;
  signer: AccountSigner;
}

export function signingAccount(address: string, keyHex: string): SigningAccount {
  return { address: AccountAddress.fromBase58(address), signer: buildBasicAccountSigner(keyHex) };
}

/** Throws unless a finalized outcome is a successful account transaction. */
export function assertSucceeded(outcome: BlockItemSummaryInBlock, what: string): void {
  const s = outcome.summary;
  if (!isKnown(s)) throw new Error(`${what}: unknown outcome`);
  if (s.type !== TransactionSummaryType.AccountTransaction) throw new Error(`${what}: not an account transaction`);
  if (s.transactionType === TransactionKindString.Failed) {
    throw new Error(`${what}: rejected (${JSON.stringify(s.rejectReason, (_k, v) => (typeof v === "bigint" ? v.toString() : v))})`);
  }
}

/** What the payer of a finalized transaction paid: the sponsor if sponsored, else the sender. */
export function paidCost(outcome: BlockItemSummaryInBlock): bigint | undefined {
  const s = outcome.summary;
  if (!isKnown(s) || s.type !== TransactionSummaryType.AccountTransaction) return undefined;
  return s.sponsor ? s.sponsor.cost.microCcdAmount : s.cost;
}

/** A transaction's state for settling the daily cap: finalized with who paid what, still pending, or unknown to the node. */
export async function txOutcome(grpc: Pick<ConcordiumGRPCClient, "getBlockItemStatus">, txHash: string): Promise<TxOutcome> {
  let status;
  try {
    status = await grpc.getBlockItemStatus(TransactionHash.fromHexString(txHash));
  } catch (e) {
    // gRPC NOT_FOUND (code 5): the node has never seen it, or dropped it.
    const err = e as { code?: number; message?: string };
    if (err.code === 5 || /not.?found/i.test(err.message ?? "")) return { state: "absent" };
    throw e;
  }
  if (status.status !== TransactionStatusEnum.Finalized) return { state: "pending" };
  const s = status.outcome.summary;
  if (!isKnown(s) || s.type !== TransactionSummaryType.AccountTransaction) return { state: "finalized" };
  return {
    state: "finalized",
    sender: AccountAddress.toBase58(s.sender),
    ...(s.sponsor ? { sponsor: AccountAddress.toBase58(s.sponsor.sponsor) } : {}),
    costMicroCcd: s.sponsor ? s.sponsor.cost.microCcdAmount : s.cost,
  };
}

const FINALIZATION_POLL_MS = 2_000;

/**
 * Waits for a transaction to finalize by asking for its status every two seconds.
 * The SDK's waitForTransactionFinalization listens to a block stream, and that
 * stream carries the client's 15-second call deadline: a transaction that took
 * longer to finalize failed the request even though it went through. Each status
 * call here is short, so only the overall timeout applies.
 */
export async function waitFinalized(
  grpc: Pick<ConcordiumGRPCClient, "getBlockItemStatus">,
  hash: TransactionHash.Type,
  timeoutMs = FINALIZATION_TIMEOUT_MS,
  pollMs = FINALIZATION_POLL_MS,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  now: () => number = Date.now,
): Promise<BlockItemSummaryInBlock> {
  const end = now() + timeoutMs;
  for (;;) {
    try {
      const status = await grpc.getBlockItemStatus(hash);
      if (status.status === TransactionStatusEnum.Finalized) return status.outcome;
    } catch (e) {
      // The node may not list a transaction it has only just received; anything else is a real error.
      const err = e as { code?: number; message?: string };
      if (!(err.code === 5 || /not.?found/i.test(err.message ?? ""))) throw e;
    }
    if (now() >= end) throw new Error(`transaction ${TransactionHash.toHexString(hash)} not finalized after ${Math.round(timeoutMs / 1000)}s`);
    await sleep(pollMs);
  }
}

/** Runs tasks one at a time, so one account's nonces are used in order. */
export class SerialQueue {
  private tail: Promise<unknown> = Promise.resolve();
  run<T>(task: () => Promise<T>): Promise<T> {
    const next = this.tail.then(task, task);
    this.tail = next.catch(() => undefined);
    return next;
  }
}

/** Reduces a checked V1 presentation to what the claim rules read. */
export function summarisePresentation(p: VerifiablePresentationV1.Type): CheckedCredential[] {
  return p.verifiableCredential.map((cred) => {
    const revealed: Record<string, string> = {};
    for (const st of cred.credentialSubject.statement) {
      if (st.type === "AttributeValue") revealed[String(st.attributeTag)] = String(st.attributeValue);
    }
    if (VerifiableCredentialV1.isAccountCredential(cred)) {
      const credId = CredentialRegistrationId.toHexString(AccountCredentialDID.fromJSON(cred.credentialSubject.id).credId);
      return { kind: "account" as const, credId, revealed };
    }
    return { kind: "identity" as const, revealed };
  });
}

export class NodeChain implements ClaimChain, ChainReader {
  private readonly queue = new SerialQueue();

  constructor(
    private readonly grpc: ConcordiumGRPCClient,
    private readonly executor: SigningAccount,
    /** Reserves a fee against the sponsor daily cap; throws to refuse. Used for openChallenge, which anyone can trigger. */
    private readonly reserve?: (maxFeeMicroCcd: bigint, what: string, tx?: { sender: string; nonce: bigint; expiresAt: number }) => Spend | void,
  ) {}

  /**
   * Signs and sends an executor transaction, then waits for it to finalize.
   * A reserved fee is settled with what the transaction really cost; if it was
   * never sent, the reservation is returned.
   */
  private async sendCounted(signable: Transaction.Signable, spend: Spend | void, what: string, submitted?: (txHash: string) => void): Promise<string> {
    // If sending throws, the transaction may still have reached the node: the
    // reservation stays open, and the settle loop returns it once it has
    // expired with its nonce unused.
    const hash = await this.grpc.sendTransaction(await Transaction.signAndFinalize(signable, this.executor.signer));
    const hex = TransactionHash.toHexString(hash);
    if (spend) spend.submitted(hex);
    submitted?.(hex);
    const outcome = await waitFinalized(this.grpc, hash);
    const cost = paidCost(outcome);
    if (spend && cost !== undefined) spend.settle(cost);
    assertSucceeded(outcome, what);
    return hex;
  }

  getBlockItemStatus(hash: TransactionHash.Type) {
    return this.grpc.getBlockItemStatus(hash);
  }

  private async confirm(hash: TransactionHash.Type, what: string): Promise<string> {
    const outcome = await waitFinalized(this.grpc, hash);
    assertSucceeded(outcome, what);
    return TransactionHash.toHexString(hash);
  }

  private update(
    estate: EstateRef,
    entrypoint: string,
    parameter: Parameter.Type,
    reserve?: (maxFeeMicroCcd: bigint, tx: { sender: string; nonce: bigint; expiresAt: number }) => Spend | void,
    dryRunFirst = false,
  ): Promise<string> {
    return this.queue.run(async () => {
      // Calls the agent makes on its own timer run first as a free simulation on the last finalized
      // block, inside the queue so any earlier call (a release, say) has finalized: if the contract
      // would refuse it, nothing is sent and no fee is paid.
      if (dryRunFirst) {
        const sim = await this.grpc.invokeContract({
          invoker: this.executor.address,
          contract: ContractAddress.create(estate.index, estate.subindex),
          method: ReceiveName.create(CONTRACT_NAME, EntrypointName.fromString(entrypoint)),
          parameter,
          energy: UPDATE_ENERGY,
        });
        if (sim.tag !== "success") throw new Error(`${entrypoint} would be refused by the contract, not sent`);
      }
      const { nonce } = await this.grpc.getNextAccountNonce(this.executor.address);
      const signable = Transaction.updateContract(
        {
          amount: CcdAmount.zero(),
          address: ContractAddress.create(estate.index, estate.subindex),
          receiveName: ReceiveName.create(CONTRACT_NAME, EntrypointName.fromString(entrypoint)),
          message: parameter,
        },
        UPDATE_ENERGY,
      )
        .addMetadata({ sender: this.executor.address, nonce, expiry: TransactionExpiry.futureMinutes(5) })
        .build();
      const spend = reserve ? reserve(await this.maxFee(signable), this.txMeta(nonce.value)) : undefined;
      return this.sendCounted(signable, spend, entrypoint);
    });
  }

  readEstate(estate: EstateRef): Promise<EstateView> {
    return readEstateView(this.grpc, estate);
  }

  async anchorRequest(args: { nonce: Uint8Array; connectionId: string; resourceId: string; contextString: string; attribute: CommittedAttribute }) {
    const idps: IdentityProviderDID[] = [];
    for await (const ip of this.grpc.getIdentityProviders()) idps.push(new IdentityProviderDID(NETWORK, ip.ipIdentity));
    const claims = VerificationRequestV1.claimsBuilder()
      .addAccountClaims(idps, (b) => {
        b.revealAttribute(args.attribute);
      })
      .getClaims();
    const context = VerificationRequestV1.createSimpleContext(args.nonce, args.connectionId, args.resourceId, args.contextString);
    return this.queue.run(async () => {
      const request = await VerificationRequestV1.createAndAnchor(this.grpc, { sender: this.executor.address, signer: this.executor.signer }, context, claims);
      const anchorTx = await this.confirm(request.transactionRef, "proof request anchor");
      return { request, anchorTx };
    });
  }

  async checkPresentation(claimId: string, request: unknown, presentationJson: unknown): Promise<PresentationCheck> {
    let presentation: VerifiablePresentationV1.Type;
    try {
      presentation = VerifiablePresentationV1.fromJSON(presentationJson as VerifiablePresentationV1.JSON);
    } catch (e) {
      return { ok: false, error: `unreadable presentation: ${(e as Error).message}` };
    }
    // The SDK's full check: context matches our request, proof verifies,
    // every credential is active (not expired, revoked or not yet valid),
    // the request anchor is on-chain, and the statements match ours.
    // A request restored from the database after a restart is its JSON form.
    const req = typeof (request as { toJSON?: unknown }).toJSON === "function" ? (request as VerificationRequestV1.Type) : VerificationRequestV1.fromJSON(request as VerificationRequestV1.JSON);
    const checked = await VerificationAuditRecordV1.createChecked(claimId, req, presentation, this.grpc, NETWORK);
    if (checked.type === "failed") return { ok: false, error: checked.error.message };
    return { ok: true, credentials: summarisePresentation(presentation), auditRecord: checked.result };
  }

  async credentialInfo(credId: string) {
    const info = await this.grpc.getAccountInfo(CredentialRegistrationId.fromHexString(credId));
    for (const c of Object.values(info.accountCredentials)) {
      if (c.value.type === "normal" && c.value.contents.credId === credId) {
        return { account: info.accountAddress, validFrom: c.value.contents.policy.createdAt, validTo: c.value.contents.policy.validTo };
      }
    }
    throw new Error("credential not found on its account");
  }

  async anchorAuditRecord(auditRecord: unknown) {
    const record = auditRecord as VerificationAuditRecordV1.Type;
    const anchorHash = new Uint8Array(VerificationAuditRecordV1.computeAnchorHash(record));
    if (anchorHash.length !== 32) throw new Error("audit anchor hash is not 32 bytes");
    const anchorTx = await this.queue.run(async () => {
      const hash = await VerificationAuditRecordV1.registerAnchor(record, this.grpc, { sender: this.executor.address, signer: this.executor.signer });
      return this.confirm(hash, "audit record anchor");
    });
    return { anchorTx, anchorHash };
  }

  attestClaim(estate: EstateRef, itemId: number, heir: AccountAddress.Type, proofAnchor: Uint8Array) {
    return this.update(estate, "attestClaim", attestClaimParameter(itemId, heir, proofAnchor));
  }

  release(estate: EstateRef, itemId: number) {
    return this.update(estate, "release", releaseParameter(itemId));
  }

  /** Opens claims; the fee is reserved against the sponsor daily cap first, whoever asked for it. */
  openChallenge(estate: EstateRef) {
    const reserve = this.reserve;
    return this.update(estate, "openChallenge", Parameter.empty(), reserve && ((fee, tx) => reserve(fee, "openChallenge", tx)));
  }

  /** The executor's sign of life while claims are open, so a backup executor cannot take over from a working one. Fee reserved against the daily cap. */
  executorPing(estate: EstateRef) {
    const reserve = this.reserve;
    return this.update(estate, "executorPing", Parameter.empty(), reserve && ((fee, tx) => reserve(fee, "executorPing", tx)), true);
  }

  /** As the owner's backup executor: takes the executor's place once the contract allows it. Fee reserved against the daily cap. */
  takeOver(estate: EstateRef) {
    const reserve = this.reserve;
    return this.update(estate, "takeOver", Parameter.empty(), reserve && ((fee, tx) => reserve(fee, "takeOver", tx)), true);
  }

  private txMeta(nonce: bigint) {
    return { sender: AccountAddress.toBase58(this.executor.address), nonce, expiresAt: Date.now() + TX_EXPIRY_MS };
  }

  private async maxFee(tx: Transaction.Type): Promise<bigint> {
    return convertEnergyToMicroCcd(Transaction.getEnergyCost(tx), await this.grpc.getBlockChainParameters()).microCcdAmount;
  }

  /** An account's available balance: what it can transfer or pay fees with. */
  async availableBalance(account: AccountAddress.Type): Promise<bigint> {
    return (await this.grpc.getAccountInfo(account)).accountAvailableBalance.microCcdAmount;
  }

  /**
   * Sends CCD from the executor to another account (a sponsor top-up). The
   * maximum fee is reserved first; submitted runs once the node accepts it.
   */
  transfer(to: AccountAddress.Type, amountMicroCcd: bigint, reserve: (maxFeeMicroCcd: bigint) => Spend | void, submitted: (txHash: string) => void): Promise<string> {
    return this.queue.run(async () => {
      const { nonce } = await this.grpc.getNextAccountNonce(this.executor.address);
      const signable = Transaction.transfer({ amount: CcdAmount.fromMicroCcd(amountMicroCcd), toAddress: to })
        .addMetadata({ sender: this.executor.address, nonce, expiry: TransactionExpiry.futureMinutes(5) })
        .build();
      const spend = reserve(await this.maxFee(signable));
      return this.sendCounted(signable, spend, "sponsor top-up", submitted);
    });
  }

  /**
   * Registers a hash on-chain from the executor account (register_data); returns the transaction hash.
   * With reserve, the transaction's maximum fee is reserved first (it throws to refuse, sending nothing).
   */
  anchorData(data: Uint8Array, reserve?: (maxFeeMicroCcd: bigint) => Spend | void): Promise<string> {
    if (data.length !== 32) throw new Error("anchor data must be a 32-byte hash");
    return this.queue.run(async () => {
      const { nonce } = await this.grpc.getNextAccountNonce(this.executor.address);
      const signable = Transaction.registerData({ data: new DataBlob(toArrayBuffer(data)) })
        .addMetadata({ sender: this.executor.address, nonce, expiry: TransactionExpiry.futureMinutes(5) })
        .build();
      const spend = reserve ? reserve(await this.maxFee(signable)) : undefined;
      return this.sendCounted(signable, spend, "anchor");
    });
  }
}

/** JSON for a signable transaction, with bigints that fit sent as numbers (as in Concordium's sponsor tutorial). */
export function signableToWire(json: unknown): unknown {
  return JSON.parse(
    JSON.stringify(json, (_k, v) => (typeof v === "bigint" ? (v <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(v) : v.toString()) : v)),
  );
}

/** The sponsor account: co-signs owners' transactions and submits heartbeats. */
export class SponsorNode implements SponsorChain {
  private readonly queue = new SerialQueue();

  constructor(
    private readonly grpc: ConcordiumGRPCClient,
    private readonly sponsor: SigningAccount,
    private readonly moduleRef: string,
    private readonly cap: SpendCap,
  ) {}

  /** Reserves the transaction's maximum fee against the daily cap; throws SpendCapReached when it is spent. */
  private async reserveFee(tx: Transaction.Type, what: string, meta: { sender: AccountAddress.Type; nonce: bigint; sponsored: boolean }): Promise<Spend> {
    const params = await this.grpc.getBlockChainParameters();
    return this.cap.reserve(convertEnergyToMicroCcd(Transaction.getEnergyCost(tx), params).microCcdAmount, what, {
      sender: AccountAddress.toBase58(meta.sender),
      nonce: meta.nonce,
      sponsored: meta.sponsored,
      expiresAt: Date.now() + TX_EXPIRY_MS,
    });
  }

  async instanceModule(estate: EstateRef): Promise<string | undefined> {
    try {
      const info = await this.grpc.getInstanceInfo(ContractAddress.create(estate.index, estate.subindex));
      if (InitName.toString(info.name) !== `init_${ContractName.toString(CONTRACT_NAME)}`) return undefined;
      return ModuleReference.toHexString(info.sourceModule);
    } catch {
      return undefined;
    }
  }

  readEstate(estate: EstateRef): Promise<EstateView> {
    return readEstateView(this.grpc, estate);
  }

  /** Builds the owner's transaction with this account as sponsor and adds the sponsor signature. */
  async sponsorPlan(plan: Extract<SponsorPlan, { ok: true }>, sender: AccountAddress.Type): Promise<{ transaction: unknown; spendId: string }> {
    const { nonce } = await this.grpc.getNextAccountNonce(sender);
    const metadata = { sender, nonce, expiry: TransactionExpiry.futureMinutes(5) };
    const parameter = Parameter.fromBuffer(toArrayBuffer(plan.parameter));
    const sponsorable =
      plan.kind === "update"
        ? Transaction.updateContract(
            {
              amount: CcdAmount.fromMicroCcd(plan.amountMicroCcd),
              address: ContractAddress.create(plan.estate.index, plan.estate.subindex),
              receiveName: ReceiveName.create(CONTRACT_NAME, EntrypointName.fromString(plan.entrypoint)),
              message: parameter,
            },
            Energy.create(plan.energy),
          )
            .addMetadata(metadata)
            .addSponsor(this.sponsor.address)
            .build()
        : Transaction.initContract(
            { amount: CcdAmount.zero(), moduleRef: ModuleReference.fromHexString(this.moduleRef), initName: CONTRACT_NAME, param: parameter },
            Energy.create(plan.energy),
          )
            .addMetadata(metadata)
            .addSponsor(this.sponsor.address)
            .build();
    // The owner's wallet sends it; the client reports the hash so the real fee replaces the reservation.
    const spend = await this.reserveFee(sponsorable, plan.kind === "update" ? plan.entrypoint : "init", { sender, nonce: nonce.value, sponsored: true });
    try {
      const sponsored = await Transaction.sponsor<Payload.Type>(sponsorable, this.sponsor.signer);
      return { transaction: signableToWire(Transaction.toJSON(sponsored)), spendId: spend.id };
    } catch (e) {
      spend.release();
      throw e;
    }
  }

  /** Sends heartbeatCheckIn as the sponsor's own transaction. Call only after checkHeartbeat passed. */
  submitHeartbeat(estate: EstateRef, nonce: bigint, expiryMs: bigint, signature: Uint8Array): Promise<string> {
    return this.queue.run(async () => {
      const { nonce: seq } = await this.grpc.getNextAccountNonce(this.sponsor.address);
      const signable = Transaction.updateContract(
        {
          amount: CcdAmount.zero(),
          address: ContractAddress.create(estate.index, estate.subindex),
          receiveName: ReceiveName.create(CONTRACT_NAME, EntrypointName.fromString("heartbeatCheckIn")),
          message: heartbeatParameter(nonce, expiryMs, signature),
        },
        Energy.create(HEARTBEAT_ENERGY),
      )
        .addMetadata({ sender: this.sponsor.address, nonce: seq, expiry: TransactionExpiry.futureMinutes(5) })
        .build();
      const spend = await this.reserveFee(signable, "heartbeatCheckIn", { sender: this.sponsor.address, nonce: seq.value, sponsored: false });
      const finalized = await Transaction.signAndFinalize(signable, this.sponsor.signer);
      const hash = await this.grpc.sendTransaction(finalized);
      spend.submitted(TransactionHash.toHexString(hash));
      const outcome = await waitFinalized(this.grpc, hash);
      const cost = paidCost(outcome);
      if (cost !== undefined) spend.settle(cost);
      assertSucceeded(outcome, "heartbeatCheckIn");
      return TransactionHash.toHexString(hash);
    });
  }
}

function toArrayBuffer(u: Uint8Array): ArrayBuffer {
  return u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;
}

async function readEstateView(grpc: ConcordiumGRPCClient, estate: EstateRef): Promise<EstateView> {
  const result = await grpc.invokeContract({
    contract: ContractAddress.create(estate.index, estate.subindex),
    method: ReceiveName.create(CONTRACT_NAME, EntrypointName.fromString("view")),
  });
  if (result.tag !== "success" || !result.returnValue) throw new Error("view failed");
  return decodeView(new Uint8Array(ReturnValue.toBuffer(result.returnValue)));
}
