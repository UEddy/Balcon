/**
 * Every piece of user-facing wording for the owner and heir screens.
 *
 * Rule: people never see the word "estate". The owner's whole set is "your
 * valuables", one entry is "a valuable", and the heir sees "Valuables left
 * to you". Code, contract names, API paths and technical docs keep "estate".
 * A test fails if any text here says "estate".
 */
export const COPY = {
  ownerIntro: "Concordium testnet. Connect the wallet that holds, or will hold, your valuables.",
  heirLink: "Something was left to me",
  createTitle: "Set up your valuables",
  checkinEvery: "Check in at least every",
  challengePeriod: "Waiting period",
  challengePeriodHelp: "Heirs receive nothing until this has passed.",
  streakCap: "Device check-ins in a row before a wallet check-in is needed",
  days: "days",
  create: "Set up (fee paid by Balcon)",
  openTitle: "Already set up? Open by number",
  openPlaceholder: "Number",
  open: "Open",
  yourValuables: "Your valuables",
  switchSet: "Switch",
  notOwner: "This wallet did not set up these valuables.",
  setupFeeTitle: "1. Setup fee (x402)",
  paid: "Paid.",
  passkeyTitle: "2. Passkey",
  loggedIn: "Logged in with a passkey.",
  login: "Log in with passkey",
  addPasskey: "Add a passkey (wallet signs once)",
  valuablesTitle: "3. Your valuables",
  needFeeAndPasskey: "Pay the setup fee and log in with a passkey to add valuables.",
  checkInTitle: "4. Check in",
  checkIn: "Check in with your wallet (fee paid by Balcon)",
  oneTap: {
    checkIn: "Check in",
    setUp: "Set up one-tap check-in on this device (wallet signs once)",
    useThisDevice: "Use this device for one-tap check-in instead (wallet signs once)",
    turnOff: "Turn off one-tap check-in (wallet signs once)",
    setUpDone: "One-tap check-in is ready on this device.",
    turnedOff: "One-tap check-in is off.",
    checkedIn: "Checked in.",
    intro: "After you log in with your passkey, one tap checks you in. No wallet needed.",
    unsupported: "This browser can't keep a secure device key, so check in with your wallet.",
    notActive: "Only a wallet check-in counts right now.",
    overdue: "The check-in deadline has passed. Only a wallet check-in counts now.",
    otherDevice: "One-tap check-in is set up on another device.",
    loginNeeded: "Log in with your passkey to check in with one tap.",
    capReached: "You've used every one-tap check-in in a row. Check in with your wallet to reset them.",
    lastBeforeCap: "This is your last one-tap check-in before your wallet is needed. Next time, check in with your wallet.",
    left: (n: number) => `${n} one-tap check-in${n === 1 ? "" : "s"} left before your wallet is needed.`,
  },
  nextDue: (when: string) => `Next check-in due by ${when}.`,
  working: "Working: confirm in your wallet if it asks, then wait for finalization.",
  // Valuables list and editor
  noValuables: "No valuables yet.",
  firstValuableHint: "Anything that matters: gold, accounts, crypto, papers.",
  addValuable: "Add a valuable",
  name: "Name",
  kind: "Kind",
  kindCcd: "CCD kept safe by Balcon",
  kindElsewhere: "Held elsewhere",
  heldElsewhere: "held elsewhere",
  amountCcd: "Amount (CCD)",
  heirIdentifiedBy: "Heir identified by",
  heirsNumber: (label: string) => `Heir's ${label}`,
  review: "Review",
  matchExactly: "Balcon will match the heir by exactly this value:",
  normalisedNote: "Spaces and dashes are removed and letters are uppercased. Check it against the heir's document.",
  confirmAdd: "Confirm and add",
  edit: "Edit",
  remove: "Remove",
  nameMissing: "Give the valuable a name.",
  numberMissing: "Enter the heir's document number.",
  serverReadDifferently: "The server read the number differently. Nothing was saved; please re-enter it.",
  saveAll: (count: number, total: string) => `Save all ${count} valuable${count === 1 ? "" : "s"} (${total}) with one wallet signature`,
  // Status, shown to owners and heirs
  status: { Active: "Owner checking in", Challenge: "Check-ins have stopped. Heirs can now claim.", Settled: "Everything handed over" } as Record<string, string>,
  // Heir screen
  heirTitle: "Valuables left to you",
  heirIntro:
    "You need no CCD and sign no transaction. You approve one proof in the Concordium ID app, revealing your document number only to the executor, which checks it against the owner's sealed record.",
  heirNumber: "Your claim number",
  heirNumberHelp: "It's in the message from Balcon.",
  lookUp: "Look up",
  claimsNotOpen: "Claims open once the owner has missed a check-in.",
  claim: "Claim this valuable",
  valuableOf: (position: number, total: number) => `Valuable ${position} of ${total}`,
  claimedBy: (heir: string) => `claimed by ${heir}; handed over after the waiting period`,
  handedOver: "handed over",
  connectIdApp: "Connect Concordium ID app",
  idAppConnected: "Concordium ID app connected.",
  disconnect: "Disconnect",
  claimDone: "Claim confirmed",
  payoutAccount: "Payout account (the one behind your proof):",
  releaseAfterWait: "The executor hands it over after the waiting period, unless the owner checks in first.",
  heirSteps: {
    anchoring: "Anchoring your proof request on testnet.",
    "waiting-for-app": "Open the Concordium ID app and approve the request.",
    checking: "Checking your proof and confirming your claim on-chain.",
  },
} as const;

/** Readable text for error codes from the backend and the flows. Unknown codes are shown as they are, unless they mention "estate". */
const ERRORS: Record<string, string> = {
  "not-a-balcon-estate": "No Balcon valuables were found under that number.",
  "estate-not-in-challenge": "Claims are not open: the owner is still checking in.",
  "other-executor": "These valuables are looked after by a different executor.",
  "not-owner": "This wallet did not set up these valuables.",
  "not-logged-in": "Log in with your passkey first.",
  "setup-not-paid": "Pay the setup fee first.",
  "rate-limited": "Too many attempts. Please wait a little and try again.",
  "daily-cap": "Balcon has reached today's limit for paying fees. Please try again tomorrow.",
  "no-match": "Your proof does not match the owner's record for this valuable.",
  "credential-expired": "Your Concordium ID credential has expired or expires this month.",
  "item-attested": "This valuable has already been claimed.",
  "item-released": "This valuable has already been handed over.",
  "item-not-found": "There is no such valuable.",
  "unexpected-payment-requirements": "The payment request did not match Balcon's published fee. Nothing was paid.",
  "not-finalized-in-time": "The transaction is taking longer than expected. Check again in a minute.",
  "empty-map": "Add at least one valuable first.",
  "streak-cap": "You've used every one-tap check-in in a row. Check in with your wallet.",
  overdue: "The check-in deadline has passed. Check in with your wallet.",
  "bad-nonce": "Another check-in just went through. Refresh and try again if needed.",
  "no-heartbeat-key": "One-tap check-in is not set up.",
  "bad-signature": "This device's key no longer matches. Set up one-tap check-in again.",
  "not-active": "Only a wallet check-in counts right now.",
  expired: "That check-in took too long. Please try again.",
};

export function errorText(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e);
  const [code, detail] = raw.split(": ", 2);
  const known = ERRORS[code ?? ""];
  if (known) return known;
  if (code === "payment-refused" && detail && ERRORS[detail]) return ERRORS[detail]!;
  return /estate/i.test(raw) ? "Something went wrong. Please try again." : raw;
}
