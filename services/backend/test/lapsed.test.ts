/**
 * Hard rule: a lapsed year never affects check-ins (wallet or one-tap),
 * withdraw, heir claims, attest or release. Lapse only pauses sponsored edits
 * and new estates. These tests run each of those paths for an owner whose
 * year has run out, against the real store.
 */
import { generateKeyPairSync, sign, webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AccountAddress } from "@concordium/web-sdk";
import { ClaimService, type ClaimChain } from "../src/claims.js";
import { nomineeCommitment } from "../src/commitment.js";
import type { EstateItem, EstateView } from "../src/contract.js";
import { NOTE_MAGIC, loadNotesKey, noteAad, openReleasedNote, sha256, uploadNote, type NotesKey } from "../src/notes.js";
import { HeartbeatRequest, PAID_YEAR_ENTRYPOINTS, RateLimiter, SPONSORED_ENTRYPOINTS, SponsorRequest, checkHeartbeat, heartbeatMessage, planSponsorship, type SponsoredEntrypoint } from "../src/sponsor.js";
import { Store } from "../src/store.js";
import { yearActive } from "../src/yearFee.js";

const addr = (n: number) => AccountAddress.fromBuffer(new Uint8Array(32).fill(n).buffer);
const OWNER = addr(1), EXECUTOR = addr(2), HEIR = addr(3);
const O58 = AccountAddress.toBase58(OWNER);
const MODULE = "cd".repeat(32);
const ESTATE = { index: 7001n, subindex: 0n };
const NOW = Date.UTC(2028, 0, 10);
const SALT = new Uint8Array(32).fill(0x5a);
const DOC = "AB123456";
const COMMIT = nomineeCommitment(SALT, "idDocNo", DOC);
const HEIR_CRED = "aa".repeat(48);
const NET = "ccd:4221332d34e1694168c2a0c0b3fd0f27";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const RAW_PUB = new Uint8Array(Buffer.from(publicKey.export({ format: "jwk" }).x!, "base64url"));

/** A store holding an owner who paid one year, which ended a week before NOW. */
function lapsedStore() {
  const store = new Store(":memory:");
  store.claimYear("ab".repeat(32), O58, 1500n, (f) => (f ? 1500n : 500n), Date.UTC(2027, 0, 3));
  expect(store.paidUntil(O58)).toBe(Date.UTC(2028, 0, 3));
  expect(yearActive(store, O58, NOW)).toBe(false);
  store.putSecret(ESTATE, COMMIT, { salt: SALT, attribute: "idDocNo" });
  return store;
}

const item = (over: Partial<EstateItem> = {}): EstateItem => ({
  id: 0, kind: "Ccd", amountMicroCcd: 5_000_000n, nomineeCommitment: COMMIT, sealedHash: new Uint8Array(32), attestation: undefined, released: false, ...over,
});
const view = (over: Partial<EstateView> = {}): EstateView => ({
  owner: OWNER, executor: EXECUTOR, checkinIntervalMs: 180_000n, challengePeriodMs: 120_000n, lastCheckin: new Date(NOW - 60_000),
  status: { kind: "Active" }, items: [item()], heartbeatKey: RAW_PUB, heartbeatNonce: 3n, heartbeatStreak: 0, maxHeartbeatStreak: 2, ...over,
});

describe("a lapsed owner", () => {
  it("still gets sponsored check-ins, withdraw and heartbeat-key changes; edits and new estates pause", async () => {
    const store = lapsedStore();
    const deps = {
      chain: { instanceModule: async () => MODULE, readEstate: async () => view() },
      moduleRef: MODULE,
      executor: EXECUTOR,
      limiter: new RateLimiter(100, 1000, 3_600_000, () => NOW),
      yearActive: (a: AccountAddress.Type) => yearActive(store, AccountAddress.toBase58(a), NOW),
    };
    const update = (entrypoint: SponsoredEntrypoint, amount = "0") =>
      planSponsorship(SponsorRequest.parse({ kind: "update", sender: O58, estate: { index: "7001", subindex: "0" }, entrypoint, parameterHex: "", amountMicroCcd: amount }), deps);

    for (const ep of ["checkIn", "withdraw", "setHeartbeatKey", "setExecutors"] as const) expect(await update(ep)).toMatchObject({ ok: true, entrypoint: ep });
    // Naming a backup executor is sponsored only on the current module, which has it; estates of earlier modules still get everything else.
    const OLD = "ef".repeat(32);
    const old = { ...deps, chain: { ...deps.chain, instanceModule: async () => OLD }, previousModuleRefs: [OLD] };
    const onOld = (entrypoint: SponsoredEntrypoint) =>
      planSponsorship(SponsorRequest.parse({ kind: "update", sender: O58, estate: { index: "7001", subindex: "0" }, entrypoint, parameterHex: "" }), old);
    expect(await onOld("setExecutors")).toEqual({ ok: false, reason: "not-balcon-estate" });
    expect(await onOld("checkIn")).toMatchObject({ ok: true, entrypoint: "checkIn" });
    const unknown = { ...deps, chain: { ...deps.chain, instanceModule: async () => OLD } };
    expect(await planSponsorship(SponsorRequest.parse({ kind: "update", sender: O58, estate: { index: "7001", subindex: "0" }, entrypoint: "checkIn", parameterHex: "" }), unknown)).toEqual({ ok: false, reason: "not-balcon-estate" });
    for (const ep of PAID_YEAR_ENTRYPOINTS) expect(await update(ep)).toEqual({ ok: false, reason: "year-lapsed" });
    // Every sponsored entrypoint is one or the other; nothing else is gated.
    expect(Object.keys(SPONSORED_ENTRYPOINTS).sort()).toEqual([...PAID_YEAR_ENTRYPOINTS, "checkIn", "withdraw", "setHeartbeatKey", "setExecutors"].sort());
    const init = SponsorRequest.parse({ kind: "init", sender: O58, parameterHex: Buffer.from(AccountAddress.toBuffer(EXECUTOR)).toString("hex") });
    expect(await planSponsorship(init, deps)).toEqual({ ok: false, reason: "year-lapsed" });

    // Renewing lifts the pause at once.
    store.claimYear("cd".repeat(32), O58, 500n, (f) => (f ? 1500n : 500n), NOW);
    expect(await update("editItems")).toMatchObject({ ok: true });
    expect(await planSponsorship(init, deps)).toMatchObject({ ok: true, kind: "init" });
  });

  it("still checks in with one tap", async () => {
    lapsedStore();
    const exp = BigInt(NOW + 5 * 60_000);
    const req = HeartbeatRequest.parse({
      estate: { index: "7001", subindex: "0" },
      nonce: "3",
      expiryMs: String(exp),
      signatureHex: sign(null, heartbeatMessage(ESTATE, 3n, exp), privateKey).toString("hex"),
    });
    const deps = { chain: { instanceModule: async () => MODULE, readEstate: async () => view() }, moduleRef: MODULE, limiter: new RateLimiter(5, 100, 3_600_000, () => NOW), now: () => NOW };
    expect(await checkHeartbeat(req, deps, O58)).toEqual({ ok: true });
  });

  it("still lets the heir claim, the executor attest and release, and the heir read the note", async () => {
    const store = lapsedStore();
    const notesKey = await loadNotesKey(generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ type: "pkcs8", format: "der" }).toString("base64"));
    const sealed = await sealFor(notesKey, "Fake demo note");
    const sealedHash = sha256(sealed);
    store.putNote(ESTATE, sealedHash, COMMIT, sealed, NOW - 86_400_000);

    let current = view({ status: { kind: "Challenge", since: new Date(NOW - 60_000) }, items: [item({ sealedHash })] });
    const calls = { attest: 0, release: 0 };
    const chain: ClaimChain = {
      anchorRequest: async () => ({ request: {}, anchorTx: "11".repeat(32) }),
      checkPresentation: async () => ({ ok: true, credentials: [{ kind: "account", credId: HEIR_CRED, revealed: { idDocNo: DOC } }], auditRecord: {} }),
      credentialInfo: async () => ({ account: HEIR, validFrom: "202401", validTo: "202912" }),
      readEstate: async () => current,
      anchorAuditRecord: async () => ({ anchorTx: "22".repeat(32), anchorHash: new Uint8Array(32).fill(7) }),
      attestClaim: async (_e, id, heir, anchor) => {
        calls.attest++;
        current = { ...current, items: current.items.map((i) => (i.id === id ? { ...i, attestation: { heir, proofAnchor: anchor, at: new Date(NOW - 200_000) } } : i)) };
        return "33".repeat(32);
      },
      release: async (_e, id) => {
        calls.release++;
        current = { ...current, items: current.items.map((i) => (i.id === id ? { ...i, released: true } : i)) };
        return "44".repeat(32);
      },
      openChallenge: async () => "66".repeat(32),
    };
    const claims = new ClaimService(chain, store, "https://trybalcon.vercel.app", () => NOW);
    const started = await claims.startClaim(ESTATE, 0, "wc-topic");
    expect((await claims.completeClaim(started.claimId, {})).heir).toBe(AccountAddress.toBase58(HEIR));
    expect(await claims.releaseDue(ESTATE)).toHaveLength(1);
    expect(calls).toEqual({ attest: 1, release: 1 });

    const opened = await openReleasedNote({ network: NET, key: notesKey, readEstate: async () => current, getNote: (e, h) => store.getNote(e, h) }, ESTATE, 0, HEIR);
    expect(opened).toEqual({ ok: true, text: "Fake demo note" });

    // While a new note upload, an edit, waits for renewal.
    const upload = await uploadNote(
      { estateOwner: async () => OWNER, yearActive: (a) => yearActive(store, AccountAddress.toBase58(a), NOW), knowsCommitment: () => true, putNote: () => {}, limit: () => true },
      O58,
      ESTATE,
      { commitmentHex: Buffer.from(COMMIT).toString("hex"), sealedBase64: Buffer.from(sealed).toString("base64") },
    );
    expect(upload).toEqual({ ok: false, reason: "year-lapsed" });
  });

  it("is never read by the heir path or the heartbeat path", () => {
    // The paid year enters only through planSponsorship's yearActive and the upload gates.
    expect(readFileSync(new URL("../src/claims.ts", import.meta.url), "utf8")).not.toMatch(/yearFee|yearActive|paidUntil/);
    const sponsor = readFileSync(new URL("../src/sponsor.ts", import.meta.url), "utf8");
    const heartbeat = sponsor.slice(sponsor.indexOf("export async function checkHeartbeat"));
    expect(heartbeat).not.toMatch(/yearFee|yearActive|paidUntil/);
  });
});

async function sealFor(key: NotesKey, text: string): Promise<Uint8Array> {
  const subtle = webcrypto.subtle;
  const P256 = { name: "ECDH", namedCurve: "P-256" } as const;
  const eph = (await subtle.generateKey(P256, true, ["deriveBits"])) as webcrypto.CryptoKeyPair;
  const ephRaw = new Uint8Array(await subtle.exportKey("raw", eph.publicKey));
  const exec = await subtle.importKey("raw", key.publicRaw, P256, false, []);
  const shared = await subtle.deriveBits({ name: "ECDH", public: exec }, eph.privateKey, 256);
  const base = await subtle.importKey("raw", shared, "HKDF", false, ["deriveKey"]);
  const aes = await subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: Buffer.concat([ephRaw, key.publicRaw]), info: Buffer.from("balcon:note:v1") }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt"]);
  const nonce = webcrypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await subtle.encrypt({ name: "AES-GCM", iv: nonce, additionalData: noteAad({ network: NET, ...ESTATE, commitment: COMMIT }) }, aes, Buffer.from(text)));
  return new Uint8Array(Buffer.concat([NOTE_MAGIC, ephRaw, nonce, ct]));
}
