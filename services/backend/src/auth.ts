/**
 * Owner dashboard login with passkeys (WebAuthn).
 *
 * A passkey authenticates the dashboard session only; it never signs a chain
 * transaction (Concordium does not verify P-256). To bind a passkey to a
 * Concordium account, registration needs proof from that account naming the
 * passkey challenge, so only the account's holder can add a passkey for it.
 * The proof is either the yearly-fee transfer carrying passkeyMemo(challenge)
 * as its memo (the browser wallet), or a wallet message signature over
 * bindingMessage (wallets that cannot send a memo through WalletConnect). Sessions are random tokens in an HttpOnly,
 * Secure, SameSite=Strict cookie; only their SHA-256 is stored.
 */
import { createHash, randomBytes } from "node:crypto";
import { AccountAddress } from "@concordium/web-sdk";
import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
  VerifiedAuthenticationResponse,
  VerifiedRegistrationResponse,
  WebAuthnCredential,
} from "@simplewebauthn/server";
import { z } from "zod";

export const SESSION_COOKIE = "balcon_session";
export const SESSION_TTL_MS = 12 * 3_600_000;
// Long enough to create the passkey, approve the fee transfer in the wallet and wait for finalization.
const CHALLENGE_TTL_MS = 10 * 60_000;

/** Wallet message signature: credential index, then key index, to a 64-byte hex signature. */
export const WalletSignature = z.record(z.string().regex(/^\d{1,3}$/), z.record(z.string().regex(/^\d{1,3}$/), z.string().regex(/^[0-9a-fA-F]{128}$/)));
export type WalletSignature = z.infer<typeof WalletSignature>;

export interface PasskeyStore {
  addPasskey(c: WebAuthnCredential & { account: string }): void;
  passkey(id: string): (WebAuthnCredential & { account: string }) | undefined;
  passkeysOf(account: string): WebAuthnCredential[];
  setCounter(id: string, counter: number): void;
  addSession(tokenHash: string, account: string, expiresAt: number): void;
  session(tokenHash: string): { account: string; expiresAt: number } | undefined;
  dropSession(tokenHash: string): void;
}

/** @simplewebauthn/server's functions, injected so tests can drive every branch. */
export interface WebAuthnLib {
  generateRegistrationOptions(o: Parameters<typeof import("@simplewebauthn/server").generateRegistrationOptions>[0]): Promise<PublicKeyCredentialCreationOptionsJSON>;
  verifyRegistrationResponse(o: Parameters<typeof import("@simplewebauthn/server").verifyRegistrationResponse>[0]): Promise<VerifiedRegistrationResponse>;
  generateAuthenticationOptions(o: Parameters<typeof import("@simplewebauthn/server").generateAuthenticationOptions>[0]): Promise<PublicKeyCredentialRequestOptionsJSON>;
  verifyAuthenticationResponse(o: Parameters<typeof import("@simplewebauthn/server").verifyAuthenticationResponse>[0]): Promise<VerifiedAuthenticationResponse>;
}

export type AuthRefusal = "unknown-challenge" | "bad-wallet-signature" | "memo-mismatch" | "passkey-not-verified" | "unknown-passkey" | "rate-limited";

export class AuthRefused extends Error {
  constructor(readonly reason: AuthRefusal) {
    super(reason);
    this.name = "AuthRefused";
  }
}

const sha256hex = (s: string) => createHash("sha256").update(s).digest("hex");

/** The exact text the owner's wallet signs to bind a passkey to the account. */
export function bindingMessage(account: string, challenge: string, origin: string): string {
  return `Balcon: add a passkey for dashboard login\nAccount: ${account}\nSite: ${origin}\nChallenge: ${challenge}`;
}

const MEMO_PREFIX = "balcon-passkey:";

/**
 * The memo the owner's fee transfer carries to link a passkey: the CBOR text
 * "balcon-passkey:" followed by SHA-256 of the registration challenge, in hex.
 * CBOR text so wallets show it as readable text.
 */
export function passkeyMemo(challenge: string): Uint8Array {
  const text = Buffer.from(MEMO_PREFIX + sha256hex(challenge), "utf8");
  // 79 bytes: CBOR major type 3 with a one-byte length.
  return new Uint8Array(Buffer.concat([Buffer.from([0x78, text.length]), text]));
}

export class AuthService {
  private readonly registrations = new Map<string, { account: string; challenge: string; expiresAt: number }>();
  private readonly logins = new Map<string, number>();

  constructor(
    private readonly deps: {
      rpID: string;
      origin: string;
      store: PasskeyStore;
      webauthn: WebAuthnLib;
      /** Verifies a wallet message signature against the account's on-chain keys. */
      verifyWallet(account: AccountAddress.Type, message: string, signature: WalletSignature): Promise<boolean>;
      /** Per-account limiter for registration, global for login. */
      limit(key: string): boolean;
      now?: () => number;
    },
  ) {}

  private now() {
    return (this.deps.now ?? Date.now)();
  }

  async registrationOptions(accountBase58: string) {
    const account = AccountAddress.fromBase58(accountBase58);
    const key = AccountAddress.toBase58(account);
    if (!this.deps.limit(`register:${key}`)) throw new AuthRefused("rate-limited");
    const options = await this.deps.webauthn.generateRegistrationOptions({
      rpName: "Balcon",
      rpID: this.deps.rpID,
      userName: key,
      userID: new Uint8Array(createHash("sha256").update(`balcon:user:${key}`).digest()),
      attestationType: "none",
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
      excludeCredentials: this.deps.store.passkeysOf(key).map((c) => ({ id: c.id, ...(c.transports ? { transports: c.transports } : {}) })),
    });
    this.prune();
    this.registrations.set(options.challenge, { account: key, challenge: options.challenge, expiresAt: this.now() + CHALLENGE_TTL_MS });
    return { options, walletMessage: bindingMessage(key, options.challenge, this.deps.origin) };
  }

  /** Verifies the passkey and the wallet signature, stores the passkey and opens a session. */
  async register(response: RegistrationResponseJSON, walletSignature: WalletSignature): Promise<{ account: string; token: string }> {
    return this.registerWith(response, async (p) => {
      const message = bindingMessage(p.account, p.challenge, this.deps.origin);
      const ok = await this.deps.verifyWallet(AccountAddress.fromBase58(p.account), message, walletSignature).catch(() => false);
      if (!ok) throw new AuthRefused("bad-wallet-signature");
    });
  }

  /**
   * Verifies the passkey against a fee transfer already checked on-chain: the
   * transfer's sender must be the account the challenge was issued for, and
   * its memo must be passkeyMemo(challenge).
   */
  async registerWithPayment(response: RegistrationResponseJSON, payment: { payer: string; memoHex: string | undefined }): Promise<{ account: string; token: string }> {
    return this.registerWith(response, async (p) => {
      const expected = Buffer.from(passkeyMemo(p.challenge)).toString("hex");
      if (p.account !== payment.payer || payment.memoHex !== expected) throw new AuthRefused("memo-mismatch");
    });
  }

  private async registerWith(response: RegistrationResponseJSON, bind: (p: { account: string; challenge: string }) => Promise<void>): Promise<{ account: string; token: string }> {
    let pending: { account: string; challenge: string; expiresAt: number } | undefined;
    const verified = await this.deps.webauthn
      .verifyRegistrationResponse({
        response,
        expectedChallenge: (c) => {
          const p = this.registrations.get(c);
          this.registrations.delete(c);
          if (!p || this.now() > p.expiresAt) return false;
          pending = p;
          return true;
        },
        expectedOrigin: this.deps.origin,
        expectedRPID: this.deps.rpID,
        requireUserVerification: true,
      })
      .catch(() => ({ verified: false }) as VerifiedRegistrationResponse);
    if (!pending) throw new AuthRefused("unknown-challenge");
    if (!verified.verified) throw new AuthRefused("passkey-not-verified");
    await bind(pending);
    const c = verified.registrationInfo.credential;
    this.deps.store.addPasskey({ id: c.id, publicKey: c.publicKey, counter: c.counter, ...(c.transports ? { transports: c.transports } : {}), account: pending.account });
    return { account: pending.account, token: this.openSession(pending.account) };
  }

  /** Drops challenges nobody answered in time, so the maps cannot grow without bound. */
  private prune() {
    const at = this.now();
    for (const [c, p] of this.registrations) if (at > p.expiresAt) this.registrations.delete(c);
    for (const [c, exp] of this.logins) if (at > exp) this.logins.delete(c);
  }

  async loginOptions() {
    if (!this.deps.limit("login")) throw new AuthRefused("rate-limited");
    const options = await this.deps.webauthn.generateAuthenticationOptions({ rpID: this.deps.rpID, userVerification: "required" });
    this.prune();
    this.logins.set(options.challenge, this.now() + CHALLENGE_TTL_MS);
    return options;
  }

  async login(response: AuthenticationResponseJSON): Promise<{ account: string; token: string }> {
    const passkey = this.deps.store.passkey(response.id);
    if (!passkey) throw new AuthRefused("unknown-passkey");
    let challengeOk = false;
    const verified = await this.deps.webauthn
      .verifyAuthenticationResponse({
        response,
        expectedChallenge: (c) => {
          const exp = this.logins.get(c);
          this.logins.delete(c);
          challengeOk = exp !== undefined && this.now() <= exp;
          return challengeOk;
        },
        expectedOrigin: this.deps.origin,
        expectedRPID: this.deps.rpID,
        credential: passkey,
        requireUserVerification: true,
      })
      .catch(() => ({ verified: false }) as VerifiedAuthenticationResponse);
    if (!challengeOk) throw new AuthRefused("unknown-challenge");
    if (!verified.verified) throw new AuthRefused("passkey-not-verified");
    this.deps.store.setCounter(passkey.id, verified.authenticationInfo.newCounter);
    return { account: passkey.account, token: this.openSession(passkey.account) };
  }

  /** The account a session token belongs to, if it is live. */
  sessionAccount(token: string | undefined): string | undefined {
    if (!token || !/^[0-9a-f]{64}$/.test(token)) return undefined;
    const s = this.deps.store.session(sha256hex(token));
    return s && this.now() <= s.expiresAt ? s.account : undefined;
  }

  logout(token: string | undefined): void {
    if (token) this.deps.store.dropSession(sha256hex(token));
  }

  private openSession(account: string): string {
    const token = randomBytes(32).toString("hex");
    this.deps.store.addSession(sha256hex(token), account, this.now() + SESSION_TTL_MS);
    return token;
  }
}

export function sessionCookie(token: string): string {
  return `${SESSION_COOKIE}=${token}; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_TTL_MS / 1000}`;
}

export const clearedSessionCookie = `${SESSION_COOKIE}=; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;

export function readSessionCookie(header: string | undefined): string | undefined {
  for (const part of (header ?? "").split(";")) {
    const [k, v] = part.trim().split("=", 2);
    if (k === SESSION_COOKIE && v) return v;
  }
  return undefined;
}
