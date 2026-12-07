/**
 * What the promo shows from the testnet run (docs/testnet-run.md). Steps that
 * have not run yet carry a clearly marked placeholder: replace each one with
 * the real transaction once it exists, here and in screens/*.json.
 */
import { shortHash } from "../../../apps/web/src/ui/Hash";

export const RUN = {
  contract: "13283",
  created: "c8fe11af1bbbc19db78c43c21992a37fd90e44af0964894231ea488943e73137",
  saved: "ed11e034ee6a7e0e559822db684fb725d0e3c3167862e1e9a832aa329ccaaee2",
  checkIn: "e30ad17b2f5c81b5686eedda9fba8e58dd4cf30764a76e2b9d875eb206acdc15",
  deadline: "17:20:49",
  claimsOpened: "17:21:11",
  agent: "1978",
  badge: "JyP9XQ1VyQ8dYhJ51Hg2x",
  register: "012b782adb16ba386deed2ea6e60ec050f4acc0f627bcb9be662ff50032644d7",
  setAgentWallet: "d7570a2ac25c90aa7eca24b6c18c2a109f7d9cfa20949b622ab6aab3d7ec6215",
  /** Not in docs/testnet-run.md yet. */
  x402Payment: "PLACEHOLDER_X402_PAYMENT_TX",
  /** The heir steps have not run yet. */
  proofRequest: "PLACEHOLDER_PROOF_REQUEST_TX",
  claim: "PLACEHOLDER_CLAIM_TX",
  release: "PLACEHOLDER_RELEASE_TX",
} as const;

/** The only part of the heir's document number the promo ever shows. */
export const DOC_MASKED = "•••••••42";

/** A hash in short form, as the site's Hash component shows it; placeholders stay whole. */
export const short = (h: string) => (/^[0-9a-f]{64}$/.test(h) ? shortHash(h) : h);
