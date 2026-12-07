/**
 * What the promo shows from the testnet run (docs/testnet-run.md). The video
 * shows no transaction hashes: they are listed in the README and
 * docs/testnet-run.md instead.
 */
export const RUN = {
  contract: "13283",
  deadline: "17:20:49",
  claimsOpened: "17:21:11",
  /** The waiting period of the run: two minutes after the claims opened. */
  waitingEnds: "17:23:11",
  agent: "1978",
} as const;

/** The only part of the heir's document number the promo ever shows. */
export const DOC_MASKED = "•••••••42";
