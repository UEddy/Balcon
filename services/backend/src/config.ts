/**
 * Backend configuration, read only from environment variables.
 *
 * Signing keys come only from variables the operator sets on the server. The
 * backend never reads a wallet export or key file, and no error or log line
 * ever contains a variable's value.
 */
import { z } from "zod";

const hex64 = z.string().regex(/^[0-9a-fA-F]{64}$/, "must be 64 hex characters");
const base58Account = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{50}$/, "must be a base58 account address");
const u64 = z.string().regex(/^\d+$/, "must be a whole number").transform((v) => BigInt(v));

const schema = z.object({
  BALCON_NODE_HOST: z.string().min(1).default("grpc.testnet.concordium.com"),
  BALCON_NODE_PORT: z.coerce.number().int().min(1).max(65535).default(20000),
  BALCON_NETWORK: z.literal("testnet").default("testnet"),
  BALCON_HTTP_PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  /** Module reference of the deployed balcon_estate module: only its instances are served. */
  BALCON_MODULE_REF: hex64,
  /** Earlier balcon_estate modules, comma separated, whose estates are still served (claims, check-ins, release). New estates use BALCON_MODULE_REF. */
  BALCON_PREVIOUS_MODULE_REFS: z
    .string()
    .default("")
    .transform((v) => v.split(",").map((x) => x.trim().toLowerCase()).filter((x) => x.length > 0))
    .pipe(z.array(z.string().regex(/^[0-9a-f]{64}$/))),
  /** Public origin of the web app, used as the proof request resource id. */
  BALCON_APP_ORIGIN: z.url({ protocol: /^https?$/ }),
  BALCON_EXECUTOR_ACCOUNT: base58Account,
  BALCON_EXECUTOR_KEY: hex64,
  BALCON_SPONSOR_ACCOUNT: base58Account,
  BALCON_SPONSOR_KEY: hex64,
  /** One-time fee per owner account, paid with the first year. Must be above zero so a first payment and a renewal never cost the same. */
  BALCON_SETUP_FEE_MICROCCD: u64.refine((v) => v > 0n, "must be above zero"),
  BALCON_YEARLY_FEE_MICROCCD: u64,
  /** Most the sponsor account may pay in fees per UTC day, across all users. */
  BALCON_SPONSOR_DAILY_CAP_MICROCCD: u64,
  /**
   * Sponsor top-ups from fee earnings: when the sponsor's available balance is
   * below BALCON_SPONSOR_TOP_UP_BELOW_MICROCCD, the executor sends it up to
   * BALCON_SPONSOR_TOP_UP_MICROCCD. Both or neither; unset turns top-ups off.
   */
  BALCON_SPONSOR_TOP_UP_BELOW_MICROCCD: z.preprocess((v) => (v === "" ? undefined : v), u64.optional()),
  BALCON_SPONSOR_TOP_UP_MICROCCD: z.preprocess((v) => (v === "" ? undefined : v), u64.refine((v) => v > 0n, "must be above zero").optional()),
  /** P-256 private key for sealed notes, PKCS#8 DER in base64 (one line). */
  BALCON_NOTES_KEY: z.string().regex(/^[A-Za-z0-9+/]{100,400}={0,2}$/, "base64 PKCS#8 P-256 key"),
  /** Groq API key for the handover plan's wording. Optional: without it the plan uses Balcon's fixed templates. */
  // Optional: empty means unset, and the handover plan uses its fixed templates.
  GROQ_API_KEY: z.preprocess((v) => (v === "" ? undefined : v), z.string().regex(/^[A-Za-z0-9_-]{20,200}$/, "letters, digits, _ and - only").optional()),
  /**
   * Telegram bot from @BotFather: its token (secret) and its username. Both or
   * neither; unset turns Telegram messages off.
   */
  BALCON_TELEGRAM_BOT_TOKEN: z.preprocess((v) => (v === "" ? undefined : v), z.string().regex(/^\d{5,15}:[A-Za-z0-9_-]{30,60}$/, "a bot token from @BotFather").optional()),
  BALCON_TELEGRAM_BOT_USERNAME: z.preprocess((v) => (v === "" ? undefined : v), z.string().regex(/^[A-Za-z][A-Za-z0-9_]{3,31}$/, "the bot's username, without @").refine((v) => /bot$/i.test(v), "a bot username ends in bot").optional()),
  /** What another agent pays for one claim status answer, in microCCD. 0 turns the endpoint off. */
  BALCON_A2A_FEE_MICROCCD: z.preprocess((v) => (v === "" ? undefined : v), u64.default(1_000_000n)),
  /** Concordium's Agent Registry service, used to check callers' badges. */
  BALCON_AGENT_REGISTRY_URL: z.url({ protocol: /^https$/ }).default("https://agent-registry-mcp.concordium.com"),
  BALCON_DB_PATH: z.string().min(1).default("/var/lib/balcon/balcon.db"),
  /** Turns on the ID app test page's endpoints. Each test anchors a request, which costs the executor a fee. */
  BALCON_IDTEST_ENABLED: z.enum(["true", "false"]).default("false").transform((v) => v === "true"),
  /** Most ID app tests per UTC day, across all users. */
  BALCON_IDTEST_DAILY_LIMIT: z.coerce.number().int().min(0).max(1000).default(20),
});

export type Config = z.infer<typeof schema>;

const bothOrNeither = (c: { BALCON_SPONSOR_TOP_UP_BELOW_MICROCCD?: bigint | undefined; BALCON_SPONSOR_TOP_UP_MICROCCD?: bigint | undefined }) =>
  (c.BALCON_SPONSOR_TOP_UP_BELOW_MICROCCD === undefined) === (c.BALCON_SPONSOR_TOP_UP_MICROCCD === undefined);

/** Names of variables that hold secrets: never printed. */
export const SECRET_VARS = ["BALCON_EXECUTOR_KEY", "BALCON_SPONSOR_KEY", "BALCON_NOTES_KEY", "GROQ_API_KEY", "BALCON_TELEGRAM_BOT_TOKEN"] as const;

export class ConfigError extends Error {
  constructor(readonly problems: string[]) {
    super(`Invalid configuration:\n${problems.map((p) => `  ${p}`).join("\n")}`);
    this.name = "ConfigError";
  }
}

/**
 * Parses the environment. On failure the error names each bad variable and
 * what is wrong with it, never the value it holds.
 */
export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const result = schema.safeParse(env, { reportInput: false });
  if (result.success) {
    if (!bothOrNeither(result.data)) throw new ConfigError(["BALCON_SPONSOR_TOP_UP_BELOW_MICROCCD and BALCON_SPONSOR_TOP_UP_MICROCCD: set both or neither"]);
    if ((result.data.BALCON_TELEGRAM_BOT_TOKEN === undefined) !== (result.data.BALCON_TELEGRAM_BOT_USERNAME === undefined)) {
      throw new ConfigError(["BALCON_TELEGRAM_BOT_TOKEN and BALCON_TELEGRAM_BOT_USERNAME: set both or neither"]);
    }
    return result.data;
  }
  const problems = result.error.issues.map((issue) => {
    const name = issue.path.join(".");
    const missing = env[name] === undefined;
    return missing ? `${name}: not set` : `${name}: ${issue.message}`;
  });
  throw new ConfigError(problems);
}

/** A copy safe to log: secret values replaced. */
export function describeConfig(config: Config): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(config)) {
    out[k] = (SECRET_VARS as readonly string[]).includes(k) ? (v === undefined ? "[not set]" : "[set]") : String(v);
  }
  return out;
}
