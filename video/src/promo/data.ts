/**
 * What the promo shows from the testnet run (docs/testnet-run.md, run 2 on
 * contract <13329,0>, 8 Dec 2026, UTC). The video shows no transaction
 * hashes: they are listed in the README and docs/testnet-run.md instead.
 */
export const RUN = {
  contract: "13329",
  deadline: "11:00:03",
  claimsOpened: "11:00:45",
  /** The owner checked in while claims were open: the claim was cancelled. */
  ownerCheckedIn: "11:01:21",
  /** The second claim's waiting period: two minutes after it was attested. */
  waitingEnds: "11:07:21",
  released: "11:07:43",
  agent: "1978",
} as const;

/** The only part of the heir's document number the promo ever shows. */
export const DOC_MASKED = "•••••••42";
