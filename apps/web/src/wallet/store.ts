/**
 * Wallet state for the web app, independent of React.
 *
 * Wraps @concordium/wallet-connectors: one store owns at most one connection,
 * follows the wallet's account and chain changes, and refuses to send anything
 * unless the wallet is on Concordium testnet with an account selected.
 */
import { AccountAddress, AccountTransactionType, CcdAmount, ContractAddress, ContractName, DataBlob, Energy, ModuleReference, Parameter, ReceiveName, type AccountTransactionSignature, type CredentialStatements, type Transaction, type VerifiablePresentation } from "@concordium/web-sdk";
import { COPY } from "../copy";
import { forWallet } from "./sponsoredRequest";
import { moduleSchemaFromBase64, type WalletConnection, type WalletConnectionDelegate, type WalletConnector } from "@concordium/wallet-connectors";

/** cwallet: the Concordium Wallet over WalletConnect with the ID app's namespace, diagnostic on /idtest. */
export type WalletKind = "browser" | "walletconnect" | "idapp" | "cwallet";

export type WalletState =
  | { status: "idle" }
  /** pairingLink: the ID app's concordiumidapp://wc?uri=... link while it waits to be scanned or tapped. */
  | { status: "connecting"; kind: WalletKind; pairingLink?: string }
  /** reconnecting: the wallet had dropped this site and is asking the owner to connect it again. */
  | { status: "connected"; kind: WalletKind; account: string | undefined; onTestnet: boolean; reconnecting?: boolean }
  | { status: "error"; kind: WalletKind; message: string };

export interface ConnectorHandle {
  connector: WalletConnector;
  /** Genesis hash of the chain the wallet is on now, if the wallet can say. */
  currentChain(): Promise<string | undefined>;
  /** The connection id a V1 proof request is bound to (the WalletConnect topic). */
  connectionId?(connection: WalletConnection): string;
  /** Sends a V1 verification request (as JSON) and returns the presentation JSON. */
  requestPresentationV1?(connection: WalletConnection, request: unknown): Promise<unknown>;
  /** Stops a connection attempt that shows its own pairing link. */
  cancelConnect?(): void;
  /**
   * The account the wallet has connected to this site right now (browser
   * wallet). Undefined when the wallet is locked or no longer has this site
   * connected: it then refuses every request with "Site is not whitelisted".
   */
  connectedAccount?(): Promise<string | undefined>;
  /** Asks the wallet to connect this site again; the wallet prompts the owner. */
  reconnect?(): Promise<void>;
}

export type ConnectorFactory = (kind: WalletKind, delegate: WalletConnectionDelegate, onPairingLink: (link: string | undefined) => void) => Promise<ConnectorHandle>;

export class WalletError extends Error {
  constructor(
    readonly code: "not-connected" | "no-account" | "wrong-network" | "busy" | "unsupported" | "reconnect",
    message: string,
  ) {
    super(message);
    this.name = "WalletError";
  }
}

/** A request the wallet refused because it no longer has this site connected. */
function reconnectError(): WalletError {
  return new WalletError("reconnect", COPY.walletReconnect);
}

/**
 * True for the browser wallet's refusal of a site it has not connected:
 * "Site is not whitelisted" (also while the wallet is locked).
 */
export function needsReconnect(e: unknown): boolean {
  const message = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  return /not whitelisted|not allowlisted|not connected to/i.test(message);
}

export class WalletStore implements WalletConnectionDelegate {
  private state: WalletState = { status: "idle" };
  private readonly listeners = new Set<() => void>();
  private readonly connectors = new Map<WalletKind, ConnectorHandle>();
  private connection: WalletConnection | undefined;
  private chain: string | undefined;

  constructor(
    private readonly factory: ConnectorFactory,
    private readonly testnetGenesisHash: string,
  ) {}

  // React's useSyncExternalStore contract: stable snapshot until a change.
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getSnapshot = (): WalletState => this.state;

  private set(next: WalletState): void {
    this.state = next;
    for (const l of this.listeners) l();
  }

  /** An unknown chain is not testnet: nothing is sent until the wallet says which chain it is on. */
  private onTestnet(): boolean {
    return this.chain === this.testnetGenesisHash;
  }

  private kindOf(connection: WalletConnection): WalletKind | undefined {
    for (const [kind, h] of this.connectors) if (h.connector === connection.getConnector()) return kind;
    return undefined;
  }

  async connect(kind: WalletKind): Promise<void> {
    if (this.state.status === "connecting") throw new WalletError("busy", "A wallet connection is already in progress.");
    if (this.connection) await this.disconnect();
    this.set({ status: "connecting", kind });
    try {
      let handle = this.connectors.get(kind);
      if (!handle) {
        handle = await this.factory(kind, this, (link) => this.setPairingLink(kind, link));
        this.connectors.set(kind, handle);
      }
      const connection = await handle.connector.connect();
      if (!connection) {
        this.set({ status: "idle" });
        return;
      }
      this.connection = connection;
      this.chain = await handle.currentChain();
      // onConnected normally fires inside connect(); make sure state is set either way.
      const account = this.state.status === "connected" ? this.state.account : undefined;
      this.set({ status: "connected", kind, account, onTestnet: this.onTestnet() });
    } catch (e) {
      this.connection = undefined;
      this.set({ status: "error", kind, message: e instanceof Error ? e.message : String(e) });
    }
  }

  private setPairingLink(kind: WalletKind, link: string | undefined): void {
    if (this.state.status !== "connecting" || this.state.kind !== kind) return;
    this.set(link ? { status: "connecting", kind, pairingLink: link } : { status: "connecting", kind });
  }

  /** Cancels a connection attempt that is waiting on the user (the ID app's QR code). */
  cancelConnect(): void {
    if (this.state.status !== "connecting") return;
    this.connectors.get(this.state.kind)?.cancelConnect?.();
  }

  async disconnect(): Promise<void> {
    const connection = this.connection;
    this.connection = undefined;
    this.chain = undefined;
    if (connection) await connection.disconnect();
    this.set({ status: "idle" });
  }

  /** The connected account, only if the wallet is ready to sign on testnet. */
  private ready(): { connection: WalletConnection; account: string } {
    const s = this.state;
    if (!this.connection || s.status !== "connected") throw new WalletError("not-connected", "Connect a wallet first.");
    if (!s.onTestnet) throw new WalletError("wrong-network", "Switch the wallet to Concordium testnet.");
    if (!s.account) throw new WalletError("no-account", "Select an account in the wallet.");
    return { connection: this.connection, account: s.account };
  }

  /** The connected account, once the wallet is ready to sign on testnet. */
  account(): string {
    return this.ready().account;
  }

  /**
   * Runs one wallet request for the connected account. The browser wallet
   * forgets a site (after a reload, or while it is locked) and then refuses
   * every request with "Site is not whitelisted". So first ask it which account
   * it has connected to this site; if none, ask it to connect again. If the
   * request is still refused that way, connect again (unless that was just
   * done) and retry the request once. A refusal that remains becomes
   * a WalletError with plain words (code "reconnect"), never the wallet's raw words.
   */
  private async withSite<T>(send: (connection: WalletConnection, account: string) => Promise<T>, needsAccount = true): Promise<T> {
    const target = (): { connection: WalletConnection; account: string } => {
      if (needsAccount) return this.ready();
      if (!this.connection) throw new WalletError("not-connected", "Connect a wallet first.");
      return { connection: this.connection, account: this.state.status === "connected" ? (this.state.account ?? "") : "" };
    };
    target();
    const kind = this.state.status === "connected" ? this.state.kind : undefined;
    const handle = kind ? this.connectors.get(kind) : undefined;
    let reconnected = false;
    if (handle?.reconnect && handle.connectedAccount) {
      const connected = await handle.connectedAccount().catch(() => undefined);
      if (connected === undefined) {
        await this.reconnect(handle);
        reconnected = true;
      }
    }
    try {
      const { connection, account } = target();
      return await send(connection, account);
    } catch (e) {
      if (!needsReconnect(e)) throw e;
      if (!handle?.reconnect || reconnected) throw reconnectError();
    }
    await this.reconnect(handle);
    try {
      const { connection, account } = target();
      return await send(connection, account);
    } catch (e) {
      throw needsReconnect(e) ? reconnectError() : e;
    }
  }

  private async reconnect(handle: ConnectorHandle): Promise<void> {
    this.flagReconnecting(true);
    try {
      await handle.reconnect!();
    } catch {
      throw reconnectError();
    } finally {
      this.flagReconnecting(false);
    }
  }

  private flagReconnecting(on: boolean): void {
    if (this.state.status !== "connected") return;
    const { reconnecting: _was, ...rest } = this.state;
    this.set(on ? { ...rest, reconnecting: true } : rest);
  }

  /** Signs a transaction the sponsor already co-signed, and submits it. Returns the transaction hash. */
  async sendSponsored(transaction: Transaction.Signable): Promise<string> {
    return this.withSite((connection, account) => connection.signAndSendSponsoredTransaction(AccountAddress.fromBase58(account), forWallet(transaction)));
  }

  /**
   * Creates a contract with the owner paying the network fee: the fallback
   * when the wallet cannot take a sponsored request. The parameter goes as
   * JSON with the module schema; without a schema the wallet replaces an init
   * parameter with an empty one.
   */
  async sendInitContract(moduleRefHex: string, initName: string, parameterJson: unknown, moduleSchemaBase64: string, energy: bigint): Promise<string> {
    return this.withSite((connection, account) =>
      connection.signAndSendTransaction(
      account,
      AccountTransactionType.InitContract,
      {
        amount: CcdAmount.zero(),
        moduleRef: ModuleReference.fromHexString(moduleRefHex),
        initName: ContractName.fromString(initName),
        param: Parameter.empty(),
        maxContractExecutionEnergy: Energy.create(energy),
      } as never,
      { parameters: parameterJson as never, schema: moduleSchemaFromBase64(moduleSchemaBase64) },
      ),
    );
  }

  /** Sends a plain CCD transfer from the connected account (the wallet pays its own fee). Returns the hash. */
  async sendTransfer(toAddress: string, microCcd: bigint): Promise<string> {
    return this.withSite((connection, account) =>
      connection.signAndSendTransaction(account, AccountTransactionType.Transfer, {
        amount: CcdAmount.fromMicroCcd(microCcd),
        toAddress: AccountAddress.fromBase58(toAddress),
      }),
    );
  }

  /**
   * True if the connected wallet can send a transfer with a memo. The browser
   * wallet can; the mobile wallet's WalletConnect handler takes only plain
   * transfers, contract calls and token updates.
   */
  canSendMemo(): boolean {
    return this.state.status === "connected" && this.state.kind === "browser";
  }

  /** Sends a CCD transfer with a memo (at most 256 bytes) from the connected account. Browser wallet only. */
  async sendTransferWithMemo(toAddress: string, microCcd: bigint, memo: Uint8Array): Promise<string> {
    this.ready();
    if (!this.canSendMemo()) throw new WalletError("unsupported", "This wallet cannot send a transfer with a memo.");
    return this.withSite((connection, account) =>
      connection.signAndSendTransaction(account, AccountTransactionType.TransferWithMemo, {
        amount: CcdAmount.fromMicroCcd(microCcd),
        toAddress: AccountAddress.fromBase58(toAddress),
        memo: new DataBlob(memo.slice().buffer),
      }),
    );
  }

  /**
   * Sends a contract update whose parameter is given as schema JSON, with the module's
   * schema (base64). Used only by the agent registry page.
   */
  async sendSchemaUpdate(contract: { index: bigint; subindex: bigint }, receiveName: string, parameterJson: unknown, moduleSchemaBase64: string, energy: bigint): Promise<string> {
    this.ready();
    if (!this.canSendMemo()) throw new WalletError("unsupported", "Use the Concordium Browser Wallet for this step.");
    return this.withSite((connection, account) =>
      connection.signAndSendTransaction(
      account,
      AccountTransactionType.Update,
      {
        amount: CcdAmount.zero(),
        address: ContractAddress.create(contract.index, contract.subindex),
        receiveName: ReceiveName.fromString(receiveName),
        maxContractExecutionEnergy: Energy.create(energy),
      } as never,
      { parameters: parameterJson as never, schema: moduleSchemaFromBase64(moduleSchemaBase64) },
      ),
    );
  }

  /** Signs a text message with the connected account (never a transaction). */
  async signMessage(message: string): Promise<AccountTransactionSignature> {
    return this.withSite((connection, account) => connection.signMessage(account, { type: "StringMessage", value: message }));
  }

  /** Asks the wallet for a zero-knowledge presentation for a challenge from the backend. */
  async requestPresentation(challenge: string, statements: CredentialStatements): Promise<VerifiablePresentation> {
    const s = this.state;
    if (!this.connection || s.status !== "connected") throw new WalletError("not-connected", "Connect a wallet first.");
    if (!s.onTestnet) throw new WalletError("wrong-network", "Switch the wallet to Concordium testnet.");
    return this.withSite((connection) => connection.requestVerifiablePresentation(challenge, statements), false);
  }

  private handleFor(): { connection: WalletConnection; handle: ConnectorHandle } {
    const s = this.state;
    if (!this.connection || s.status !== "connected") throw new WalletError("not-connected", "Connect a wallet first.");
    if (!s.onTestnet) throw new WalletError("wrong-network", "Switch the wallet to Concordium testnet.");
    const handle = this.connectors.get(s.kind);
    if (!handle?.connectionId || !handle.requestPresentationV1) throw new WalletError("unsupported", "This wallet cannot answer V1 proof requests: use the Concordium ID app.");
    return { connection: this.connection, handle };
  }

  /** The id a V1 proof request must be bound to, for the current ID app session. */
  connectionId(): string {
    const { connection, handle } = this.handleFor();
    return handle.connectionId!(connection);
  }

  /** Asks the ID app to answer a V1 verification request from the backend. */
  async requestPresentationV1(request: unknown): Promise<unknown> {
    const { connection, handle } = this.handleFor();
    return handle.requestPresentationV1!(connection, request);
  }

  // WalletConnectionDelegate: the connectors call these.

  onConnected(connection: WalletConnection, address: string | undefined): void {
    this.connection = connection;
    const kind = this.kindOf(connection) ?? (this.state.status === "connecting" ? this.state.kind : "browser");
    this.set({ status: "connected", kind, account: address, onTestnet: this.onTestnet() });
  }

  onAccountChanged(connection: WalletConnection, address: string | undefined): void {
    if (connection !== this.connection || this.state.status !== "connected") return;
    this.set({ ...this.state, account: address });
  }

  onChainChanged(connection: WalletConnection, genesisHash: string): void {
    if (connection !== this.connection) return;
    this.chain = genesisHash;
    if (this.state.status === "connected") this.set({ ...this.state, onTestnet: this.onTestnet() });
  }

  onDisconnected(connection: WalletConnection): void {
    if (connection !== this.connection) return;
    this.connection = undefined;
    this.chain = undefined;
    this.set({ status: "idle" });
  }
}
