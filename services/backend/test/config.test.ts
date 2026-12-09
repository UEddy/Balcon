import { generateKeyPairSync } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ConfigError, describeConfig, loadConfig } from "../src/config.js";

const KEY_A = "1f".repeat(32);
const KEY_B = "2e".repeat(32);
const ACCOUNT = "3kBx2h5Y2veb4hZgAJWPrr8RyQESKm5TjzF3ti1QQ4VSYLwK1G";

const env = {
  BALCON_MODULE_REF: "ab".repeat(32),
  BALCON_APP_ORIGIN: "https://balcon.example",
  BALCON_EXECUTOR_ACCOUNT: ACCOUNT,
  BALCON_EXECUTOR_KEY: KEY_A,
  BALCON_SPONSOR_ACCOUNT: ACCOUNT,
  BALCON_SPONSOR_KEY: KEY_B,
  BALCON_SETUP_FEE_MICROCCD: "1000000000",
  BALCON_YEARLY_FEE_MICROCCD: "500000000",
  BALCON_SPONSOR_DAILY_CAP_MICROCCD: "200000000",
  // Generated per run: no key material in the repository.
  BALCON_NOTES_KEY: generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ type: "pkcs8", format: "der" }).toString("base64"),
};

describe("config", () => {
  it("loads from environment variables with testnet defaults", () => {
    const c = loadConfig(env);
    expect(c.BALCON_NETWORK).toBe("testnet");
    expect(c.BALCON_NODE_HOST).toBe("grpc.testnet.concordium.com");
    expect(c.BALCON_MODULE_REF).toBe("ab".repeat(32));
    expect(c.BALCON_SETUP_FEE_MICROCCD).toBe(1_000_000_000n);
    expect(c.BALCON_YEARLY_FEE_MICROCCD).toBe(500_000_000n);
  });

  it("takes sponsor top-up settings as a pair, and leaves top-ups off without them", () => {
    expect(loadConfig(env).BALCON_SPONSOR_TOP_UP_BELOW_MICROCCD).toBeUndefined();
    const c = loadConfig({ ...env, BALCON_SPONSOR_TOP_UP_BELOW_MICROCCD: "50000000", BALCON_SPONSOR_TOP_UP_MICROCCD: "100000000" });
    expect(c.BALCON_SPONSOR_TOP_UP_BELOW_MICROCCD).toBe(50_000_000n);
    expect(c.BALCON_SPONSOR_TOP_UP_MICROCCD).toBe(100_000_000n);
    expect(() => loadConfig({ ...env, BALCON_SPONSOR_TOP_UP_BELOW_MICROCCD: "50000000" })).toThrow(/set both or neither/);
    expect(() => loadConfig({ ...env, BALCON_SPONSOR_TOP_UP_BELOW_MICROCCD: "1", BALCON_SPONSOR_TOP_UP_MICROCCD: "0" })).toThrow(ConfigError);
  });

  it("takes the Telegram bot as a pair, never prints its token, and leaves Telegram off without it", () => {
    const token = "123456789:" + "AbC_d-".repeat(6);
    expect(loadConfig(env).BALCON_TELEGRAM_BOT_TOKEN).toBeUndefined();
    const c = loadConfig({ ...env, BALCON_TELEGRAM_BOT_TOKEN: token, BALCON_TELEGRAM_BOT_USERNAME: "BalconTestBot" });
    expect(c.BALCON_TELEGRAM_BOT_USERNAME).toBe("BalconTestBot");
    expect(JSON.stringify(describeConfig(c))).not.toContain(token);
    expect(() => loadConfig({ ...env, BALCON_TELEGRAM_BOT_TOKEN: token })).toThrow(/set both or neither/);
    expect(() => loadConfig({ ...env, BALCON_TELEGRAM_BOT_TOKEN: token, BALCON_TELEGRAM_BOT_USERNAME: "Balcon" })).toThrow(ConfigError);
    try {
      loadConfig({ ...env, BALCON_TELEGRAM_BOT_TOKEN: token + "!", BALCON_TELEGRAM_BOT_USERNAME: "BalconTestBot" });
    } catch (e) {
      expect(String(e)).not.toContain(token);
    }
  });

  it("refuses any network other than testnet", () => {
    expect(() => loadConfig({ ...env, BALCON_NETWORK: "mainnet" })).toThrow(ConfigError);
  });

  it("never puts a key value in an error message", () => {
    const badKey = "zz" + KEY_A.slice(2);
    try {
      loadConfig({ ...env, BALCON_EXECUTOR_KEY: badKey, BALCON_SPONSOR_KEY: undefined });
      expect.unreachable();
    } catch (e) {
      const msg = String((e as Error).message) + JSON.stringify(e);
      expect(msg).toContain("BALCON_EXECUTOR_KEY");
      expect(msg).toContain("BALCON_SPONSOR_KEY: not set");
      expect(msg).not.toContain(badKey);
      expect(msg).not.toContain(KEY_A.slice(4));
    }
  });

  it("treats GROQ_API_KEY as optional and secret", () => {
    expect(loadConfig(env).GROQ_API_KEY).toBeUndefined();
    expect(loadConfig({ ...env, GROQ_API_KEY: "" }).GROQ_API_KEY).toBeUndefined();
    const groq = "test-only-" + "Q7".repeat(20);
    const c = loadConfig({ ...env, GROQ_API_KEY: groq });
    expect(c.GROQ_API_KEY).toBe(groq);
    expect(JSON.stringify(describeConfig(c))).not.toContain(groq);
    expect(describeConfig(c).GROQ_API_KEY).toBe("[set]");
    try {
      loadConfig({ ...env, GROQ_API_KEY: "bad key!" + groq });
      expect.unreachable();
    } catch (e) {
      expect(String((e as Error).message)).not.toContain(groq);
    }
  });

  it("redacts keys when describing the config", () => {
    const text = JSON.stringify(describeConfig(loadConfig(env)));
    expect(text).not.toContain(KEY_A);
    expect(text).not.toContain(KEY_B);
    expect(text).toContain("[set]");
  });
});

describe("key sources", () => {
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? files(p) : [p];
    });

  it("backend source never reads a wallet export or key file", () => {
    const banned = [/decryptMobileWalletExport/, /parseWallet/, /walletExport/i, /\.export\b/, /readFile/, /createReadStream/];
    // The only file reads allowed: the contract schemas (current and first module) by literal paths, and
    // the module file the deploy tool checks against its expected reference.
    const allowed = [
      'readFileSync(new URL("../contract/balcon_estate.schema.b64", import.meta.url), "utf8")',
      'readFileSync(new URL("../contract/balcon_estate.v1.schema.b64", import.meta.url), "utf8")',
      "readFileSync(args.module)",
    ];
    for (const f of files(join(import.meta.dirname, "..", "src"))) {
      let text = readFileSync(f, "utf8").replace(/import \{ readFileSync \} from "node:fs";/, "");
      for (const a of allowed) text = text.replaceAll(a, "");
      for (const b of banned) expect(text, `${f} matches ${b}`).not.toMatch(b);
    }
  });
});
