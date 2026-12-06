import { createPrivateKey, createPublicKey } from "node:crypto";
import { describe, expect, it } from "vitest";
import { AccountAddress, buildBasicAccountSigner, signMessage, verifyMessageSignature, type AccountInfo } from "@concordium/web-sdk";
import { AuthRefused, AuthService, bindingMessage, passkeyMemo, readSessionCookie, sessionCookie, type WalletSignature, type WebAuthnLib } from "../src/auth.js";
import { Store } from "../src/store.js";

const ACCOUNT = AccountAddress.toBase58(AccountAddress.fromBuffer(new Uint8Array(32).fill(4).buffer));
const ORIGIN = "https://trybalcon.vercel.app";
const GOOD_SIG: WalletSignature = { "0": { "0": "aa".repeat(64) } };

/**
 * A fake of @simplewebauthn/server: the response names the challenge it
 * answers and whether its signature is valid, and the fake calls the
 * service's challenge check exactly as the library does.
 */
function fakeWebAuthn(): WebAuthnLib & { seen: unknown[] } {
  let n = 0;
  const seen: unknown[] = [];
  return {
    seen,
    async generateRegistrationOptions(o) {
      seen.push(o);
      return { challenge: `reg${++n}` } as never;
    },
    async verifyRegistrationResponse(o) {
      seen.push(o);
      const r = o.response as unknown as { challenge: string; valid: boolean; id: string };
      const challengeOk = typeof o.expectedChallenge === "function" ? await o.expectedChallenge(r.challenge) : o.expectedChallenge === r.challenge;
      if (!challengeOk || !r.valid) return { verified: false };
      return { verified: true, registrationInfo: { credential: { id: r.id, publicKey: new Uint8Array([1, 2, 3]), counter: 0, transports: ["internal"] } } } as never;
    },
    async generateAuthenticationOptions(o) {
      seen.push(o);
      return { challenge: `auth${++n}` } as never;
    },
    async verifyAuthenticationResponse(o) {
      seen.push(o);
      const r = o.response as unknown as { challenge: string; valid: boolean };
      const challengeOk = typeof o.expectedChallenge === "function" ? await o.expectedChallenge(r.challenge) : false;
      return { verified: challengeOk && r.valid, authenticationInfo: { newCounter: o.credential.counter + 1 } } as never;
    },
  };
}

function service(opts: { now?: () => number; walletOk?: boolean; limit?: (k: string) => boolean } = {}) {
  const store = new Store(":memory:");
  const webauthn = fakeWebAuthn();
  const signed: string[] = [];
  const svc = new AuthService({
    rpID: "trybalcon.vercel.app",
    origin: ORIGIN,
    store,
    webauthn,
    verifyWallet: async (_a, message) => {
      signed.push(message);
      return opts.walletOk ?? true;
    },
    limit: opts.limit ?? (() => true),
    ...(opts.now ? { now: opts.now } : {}),
  });
  return { svc, store, webauthn, signed };
}

const refusal = (p: Promise<unknown>) => p.then(() => "none", (e) => (e instanceof AuthRefused ? e.reason : String(e)));

describe("passkey login", () => {
  it("registers a passkey only with the account's wallet signature over the challenge, then opens a session", async () => {
    const { svc, store, webauthn, signed } = service();
    const { options, walletMessage } = await svc.registrationOptions(ACCOUNT);
    expect(walletMessage).toBe(bindingMessage(ACCOUNT, options.challenge, ORIGIN));
    expect(walletMessage).toContain(options.challenge);
    expect(webauthn.seen[0]).toMatchObject({ rpID: "trybalcon.vercel.app", userName: ACCOUNT, authenticatorSelection: { residentKey: "required", userVerification: "required" } });
    const r = await svc.register({ challenge: options.challenge, valid: true, id: "pk1" } as never, GOOD_SIG);
    expect(r.account).toBe(ACCOUNT);
    expect(signed).toEqual([walletMessage]);
    expect(webauthn.seen[1]).toMatchObject({ expectedOrigin: ORIGIN, expectedRPID: "trybalcon.vercel.app", requireUserVerification: true });
    expect(store.passkey("pk1")?.account).toBe(ACCOUNT);
    expect(svc.sessionAccount(r.token)).toBe(ACCOUNT);
  });

  it("refuses a bad wallet signature, stores nothing, and burns the challenge", async () => {
    const { svc, store } = service({ walletOk: false });
    const { options } = await svc.registrationOptions(ACCOUNT);
    expect(await refusal(svc.register({ challenge: options.challenge, valid: true, id: "pk1" } as never, GOOD_SIG))).toBe("bad-wallet-signature");
    expect(store.passkey("pk1")).toBeUndefined();
    expect(await refusal(svc.register({ challenge: options.challenge, valid: true, id: "pk1" } as never, GOOD_SIG))).toBe("unknown-challenge");
  });

  it("refuses an expired or unknown registration challenge and an unverified passkey", async () => {
    let now = 1_000_000;
    const { svc } = service({ now: () => now });
    const a = await svc.registrationOptions(ACCOUNT);
    now += 10 * 60_000 + 1;
    expect(await refusal(svc.register({ challenge: a.options.challenge, valid: true, id: "x" } as never, GOOD_SIG))).toBe("unknown-challenge");
    expect(await refusal(svc.register({ challenge: "made-up", valid: true, id: "x" } as never, GOOD_SIG))).toBe("unknown-challenge");
    const b = await svc.registrationOptions(ACCOUNT);
    expect(await refusal(svc.register({ challenge: b.options.challenge, valid: false, id: "x" } as never, GOOD_SIG))).toBe("passkey-not-verified");
  });

  it("links a passkey with the fee transfer's memo instead of a wallet signature", async () => {
    const { svc, store, signed } = service();
    const { options } = await svc.registrationOptions(ACCOUNT);
    const memo = passkeyMemo(options.challenge);
    // CBOR text: major type 3, one-byte length, then "balcon-passkey:" and 64 hex digits.
    expect(memo[0]).toBe(0x78);
    expect(memo[1]).toBe(79);
    expect(Buffer.from(memo.subarray(2)).toString()).toMatch(/^balcon-passkey:[0-9a-f]{64}$/);
    const memoHex = Buffer.from(memo).toString("hex");
    const r = await svc.registerWithPayment({ challenge: options.challenge, valid: true, id: "pk-memo" } as never, { payer: ACCOUNT, memoHex });
    expect(r.account).toBe(ACCOUNT);
    expect(svc.sessionAccount(r.token)).toBe(ACCOUNT);
    expect(store.passkey("pk-memo")?.account).toBe(ACCOUNT);
    expect(signed).toEqual([]);
  });

  it("refuses a memo for another challenge, a transfer from another account, or no memo, and stores nothing", async () => {
    const { svc, store } = service();
    const other = AccountAddress.toBase58(AccountAddress.fromBuffer(new Uint8Array(32).fill(5).buffer));
    const cases: { payer: string; memoHex: string | undefined }[] = [];
    const a = await svc.registrationOptions(ACCOUNT);
    cases.push({ payer: ACCOUNT, memoHex: Buffer.from(passkeyMemo("some-other-challenge")).toString("hex") });
    cases.push({ payer: other, memoHex: Buffer.from(passkeyMemo(a.options.challenge)).toString("hex") });
    cases.push({ payer: ACCOUNT, memoHex: undefined });
    for (const [i, p] of cases.entries()) {
      const { options } = i === 0 ? a : await svc.registrationOptions(ACCOUNT);
      const pay = i === 1 ? { ...p, memoHex: Buffer.from(passkeyMemo(options.challenge)).toString("hex") } : p;
      expect(await refusal(svc.registerWithPayment({ challenge: options.challenge, valid: true, id: `pk${i}` } as never, pay))).toBe("memo-mismatch");
      expect(store.passkey(`pk${i}`)).toBeUndefined();
    }
  });

  it("logs in with a registered passkey once per challenge and advances its counter", async () => {
    const { svc, store } = service();
    const { options } = await svc.registrationOptions(ACCOUNT);
    await svc.register({ challenge: options.challenge, valid: true, id: "pk1" } as never, GOOD_SIG);
    const login = await svc.loginOptions();
    const r = await svc.login({ id: "pk1", challenge: login.challenge, valid: true } as never);
    expect(svc.sessionAccount(r.token)).toBe(ACCOUNT);
    expect(store.passkey("pk1")?.counter).toBe(1);
    expect(await refusal(svc.login({ id: "pk1", challenge: login.challenge, valid: true } as never))).toBe("unknown-challenge");
    expect(await refusal(svc.login({ id: "nope", challenge: (await svc.loginOptions()).challenge, valid: true } as never))).toBe("unknown-passkey");
    expect(await refusal(svc.login({ id: "pk1", challenge: (await svc.loginOptions()).challenge, valid: false } as never))).toBe("passkey-not-verified");
  });

  it("ends sessions on expiry and logout, and ignores malformed tokens", async () => {
    let now = 1_000_000;
    const { svc } = service({ now: () => now });
    const { options } = await svc.registrationOptions(ACCOUNT);
    const a = await svc.register({ challenge: options.challenge, valid: true, id: "pk1" } as never, GOOD_SIG);
    const b = await svc.login({ id: "pk1", challenge: (await svc.loginOptions()).challenge, valid: true } as never);
    svc.logout(a.token);
    expect(svc.sessionAccount(a.token)).toBeUndefined();
    expect(svc.sessionAccount(b.token)).toBe(ACCOUNT);
    now += 12 * 3_600_000 + 1;
    expect(svc.sessionAccount(b.token)).toBeUndefined();
    expect(svc.sessionAccount("zz")).toBeUndefined();
    expect(svc.sessionAccount(undefined)).toBeUndefined();
  });

  it("rate limits registration per account", async () => {
    const keys: string[] = [];
    const { svc } = service({ limit: (k) => (keys.push(k), false) });
    expect(await refusal(svc.registrationOptions(ACCOUNT))).toBe("rate-limited");
    expect(keys).toEqual([`register:${ACCOUNT}`]);
  });

  it("sets a Secure, HttpOnly, SameSite=Strict cookie and reads it back", () => {
    const c = sessionCookie("ab".repeat(32));
    expect(c).toContain("HttpOnly");
    expect(c).toContain("Secure");
    expect(c).toContain("SameSite=Strict");
    expect(readSessionCookie(`x=1; ${c.split(";")[0]}`)).toBe("ab".repeat(32));
  });
});

describe("wallet binding signature (real Ed25519, SDK verification)", () => {
  it("accepts the account's own signature over the binding message and rejects any other message or key", async () => {
    const seed = "11".repeat(32);
    const pkcs8 = Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), Buffer.from(seed, "hex")]);
    const jwk = createPublicKey(createPrivateKey({ key: pkcs8, format: "der", type: "pkcs8" })).export({ format: "jwk" }) as { x: string };
    const verifyKey = Buffer.from(jwk.x, "base64url").toString("hex");
    const account = AccountAddress.fromBase58(ACCOUNT);
    const info = {
      accountAddress: account,
      accountThreshold: 1,
      accountCredentials: { 0: { value: { contents: { credentialPublicKeys: { threshold: 1, keys: { 0: { schemeId: "Ed25519", verifyKey } } } } } } },
    } as unknown as AccountInfo;
    const message = bindingMessage(ACCOUNT, "challenge-1", ORIGIN);
    const sig = await signMessage(account, message, buildBasicAccountSigner(seed));
    expect(await verifyMessageSignature(message, sig, info)).toBe(true);
    expect(await verifyMessageSignature(bindingMessage(ACCOUNT, "challenge-2", ORIGIN), sig, info)).toBe(false);
    const other = await signMessage(account, message, buildBasicAccountSigner("22".repeat(32)));
    expect(await verifyMessageSignature(message, other, info)).toBe(false);
  });
});
