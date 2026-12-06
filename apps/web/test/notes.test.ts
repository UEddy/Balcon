import { generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
// The backend's opener, so the browser's sealer is checked against the code that will open notes.
import { loadNotesKey, openNote } from "../../../services/backend/src/notes";
import { MAX_NOTE_CHARS, looksSecret, sealNote, toHex, type NoteContext } from "../src/notes/seal";

const NET = "ccd:4221332d34e1694168c2a0c0b3fd0f27";
const ctx: NoteContext = { network: NET, index: 7001n, subindex: 0n, commitment: new Uint8Array(32).fill(9) };
const executor = async () => {
  // Generated per run: no key material in the repository.
  const key = await loadNotesKey(generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ type: "pkcs8", format: "der" }).toString("base64"));
  return { key, pubHex: toHex(key.publicRaw) };
};

describe("sealed notes", () => {
  it("are opened by the backend only with the same network, contract and commitment", async () => {
    const { key, pubHex } = await executor();
    const text = "Fake demo note: the deed is in the grey file at Ada's office. Bring your ID.";
    const { sealed, hashHex } = await sealNote(text, pubHex, ctx);
    expect(hashHex).toBe(toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", sealed))));
    expect(new TextDecoder().decode(sealed.slice(0, 8))).toBe("BALCONN1");
    expect(await openNote(key, sealed, ctx)).toBe(text);
    await expect(openNote(key, sealed, { ...ctx, index: 7002n })).rejects.toThrow();
    await expect(openNote(key, sealed, { ...ctx, subindex: 1n })).rejects.toThrow();
    await expect(openNote(key, sealed, { ...ctx, network: "ccd:9dd9ca4d19e9393877d2c44b70f89acb" })).rejects.toThrow();
    await expect(openNote(key, sealed, { ...ctx, commitment: new Uint8Array(32).fill(8) })).rejects.toThrow();
  });

  it("differ every time, and refuse notes over the limit or a bad executor key", async () => {
    const { pubHex } = await executor();
    const a = await sealNote("same", pubHex, ctx);
    const b = await sealNote("same", pubHex, ctx);
    expect(a.hashHex).not.toBe(b.hashHex);
    await expect(sealNote("x".repeat(MAX_NOTE_CHARS + 1), pubHex, ctx)).rejects.toThrow("note-too-long");
    await expect(sealNote("x", "04" + "00".repeat(10), ctx)).rejects.toThrow();
  });
});

describe("secret detector", () => {
  it("lets ordinary handover notes through", () => {
    for (const t of [
      "Gold is in the bank box in Uyo, my brother has the key.",
      "Account at First Bank, branch on Aka Road. Ask for Mrs. Etim.",
      "My CCD account is 3kBx2h5Y2veb4hZgAJWPrr8RyQESKm5TjzF3ti1QQ4VSYLwK1G",
      "The hardware wallet is in the safe; the recovery sheet is with my lawyer.",
      "My seed phrase is in the drawer, in the blue envelope.",
      "The private key is on the USB stick in the safe.",
    ]) expect(looksSecret(t), t).toBeNull();
  });

  it("blocks seed phrases, keys and passwords", () => {
    expect(looksSecret("abandon ability able about above absent absorb abstract absurd abuse access accident")).toBe("seed-words");
    expect(looksSecret("key: " + "ab".repeat(32))).toBe("hex-key");
    expect(looksSecret("xprv" + "9s21ZrQH143K".repeat(10))).toBe("extended-key");
    expect(looksSecret("5HueCGU8rMjxEXxiPuD5BDku4MkFqeZyd4dZ1jvhTVqvbTLvyTJ")).toBe("wif-key");
    expect(looksSecret("Seed phrase: gold river")).toBe("secret-words");
    expect(looksSecret("password: hunter2")).toBe("secret-words");
    expect(looksSecret("PIN=4512")).toBe("secret-words");
    expect(looksSecret("private key = abc")).toBe("secret-words");
  });
});
