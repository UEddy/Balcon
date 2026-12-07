/**
 * The promo's timeline, in seconds, at 1920 by 1080 and 30 fps. One source
 * for the composition, the chapter bar and docs/video-script.md.
 */
export const FPS = 30;
export const s = (sec: number) => Math.round(sec * FPS);

export const CHAPTERS = [
  { key: "problem", label: "Problem", from: 0, dur: 25 },
  { key: "how", label: "How it works", from: 25, dur: 75 },
  { key: "proof", label: "Proof", from: 100, dur: 35 },
  { key: "balcon", label: "Balcon", from: 135, dur: 15 },
] as const;

export const TOTAL = CHAPTERS.reduce((n, c) => n + c.dur, 0);

/** A point in the recording, as a fraction of its width and height. */
export interface Key {
  /** Seconds from the start of the clip. */
  t: number;
  x: number;
  y: number;
  /** Zoom (1 shows the whole screen). */
  s?: number;
  click?: boolean;
}

export interface Recording {
  id: string;
  /** What the caption says while the clip plays. */
  title: string;
  device: "desktop" | "phone";
  /** Where Eddy records it, and what to do. */
  page: string;
  action: string;
  from: number;
  dur: number;
  /** The camera: it eases from one key to the next. */
  zoom: Key[];
  /** The cursor (desktop) or finger (phone), drawn on placeholders; clicks also ring on real clips. */
  pointer: Key[];
}

export const RECORDINGS: Recording[] = [
  {
    id: "r1-valuables",
    title: "Name who receives it",
    device: "desktop",
    page: "/app, connected with Concordium Wallet for Web, passkey logged in",
    action: "Type \"Demo gold\", choose held elsewhere, type the heir's ID document number, press Review, read the confirmation of the number, confirm, then Save all with one signature.",
    from: 25,
    dur: 14,
    zoom: [
      { t: 0, x: 0.5, y: 0.5, s: 1 },
      { t: 1.5, x: 0.35, y: 0.42, s: 1.6 },
      { t: 7, x: 0.35, y: 0.62, s: 1.7 },
      { t: 10.5, x: 0.4, y: 0.78, s: 1.5 },
      { t: 13.2, x: 0.5, y: 0.5, s: 1 },
    ],
    pointer: [
      { t: 0, x: 0.6, y: 0.7 },
      { t: 1.5, x: 0.32, y: 0.4, click: true },
      { t: 4.5, x: 0.32, y: 0.58, click: true },
      { t: 8.5, x: 0.3, y: 0.66, click: true },
      { t: 11, x: 0.36, y: 0.8, click: true },
    ],
  },
  {
    id: "r2-checkin",
    title: "One tap to check in",
    device: "phone",
    page: "/app on the phone, one-tap check-in set up on this device",
    action: "Tap Check in. Hold on \"Checked in.\" until the transaction hash shows.",
    from: 39,
    dur: 9,
    zoom: [
      { t: 0, x: 0.5, y: 0.5, s: 1 },
      { t: 1.2, x: 0.5, y: 0.55, s: 1.35 },
      { t: 8.2, x: 0.5, y: 0.5, s: 1 },
    ],
    pointer: [
      { t: 0, x: 0.7, y: 0.85 },
      { t: 2.4, x: 0.5, y: 0.58, click: true },
    ],
  },
  {
    id: "r3-stopped",
    title: "The check-ins stop",
    device: "desktop",
    page: "/app, check-in panel, demo timings (3 minutes)",
    action: "Leave it running: the countdown reaches zero and the panel says the check-in was due. No clicks.",
    from: 48,
    dur: 8,
    zoom: [
      { t: 0, x: 0.5, y: 0.5, s: 1 },
      { t: 1, x: 0.78, y: 0.3, s: 1.9 },
      { t: 7.4, x: 0.5, y: 0.5, s: 1 },
    ],
    pointer: [],
  },
  {
    id: "r4-waiting",
    title: "A waiting period you choose",
    device: "desktop",
    page: "/heir, the claim number filled in, claims opened",
    action: "Press Open claims; show \"Claims open\" with the date the waiting period ends.",
    from: 56,
    dur: 8,
    zoom: [
      { t: 0, x: 0.5, y: 0.5, s: 1 },
      { t: 1, x: 0.42, y: 0.55, s: 1.6 },
      { t: 7.4, x: 0.5, y: 0.5, s: 1 },
    ],
    pointer: [
      { t: 0, x: 0.6, y: 0.8 },
      { t: 1.8, x: 0.4, y: 0.56, click: true },
    ],
  },
  {
    id: "r5-idapp",
    title: "The heir proves it's them",
    device: "phone",
    page: "Concordium ID app on the phone, after scanning the QR code from /heir",
    action: "Show the proof request from Balcon, then tap Approve. Personal fields blurred.",
    from: 64,
    dur: 14,
    zoom: [
      { t: 0, x: 0.5, y: 0.5, s: 1 },
      { t: 2, x: 0.5, y: 0.45, s: 1.3 },
      { t: 9, x: 0.5, y: 0.82, s: 1.45 },
      { t: 13.2, x: 0.5, y: 0.5, s: 1 },
    ],
    pointer: [
      { t: 0, x: 0.75, y: 0.9 },
      { t: 10, x: 0.5, y: 0.86, click: true },
    ],
  },
  {
    id: "r6-release",
    title: "Released to the right person",
    device: "desktop",
    page: "/heir after the waiting period",
    action: "Show \"Claim confirmed\" with its three transactions, then \"Handed over\" and the payout account.",
    from: 78,
    dur: 10,
    zoom: [
      { t: 0, x: 0.5, y: 0.5, s: 1 },
      { t: 1.2, x: 0.45, y: 0.45, s: 1.55 },
      { t: 6, x: 0.45, y: 0.68, s: 1.55 },
      { t: 9.3, x: 0.5, y: 0.5, s: 1 },
    ],
    pointer: [],
  },
  {
    id: "r7-plan",
    title: "The handover plan opens",
    device: "desktop",
    page: "/heir, handover plan for Demo gold",
    action: "Scroll slowly through the note, the steps and the letter to the bank; stop on \"Logged on-chain\".",
    from: 88,
    dur: 12,
    zoom: [
      { t: 0, x: 0.5, y: 0.5, s: 1 },
      { t: 1.5, x: 0.45, y: 0.35, s: 1.45 },
      { t: 8, x: 0.45, y: 0.75, s: 1.45 },
      { t: 11.3, x: 0.5, y: 0.5, s: 1 },
    ],
    pointer: [],
  },
  {
    id: "r8-ccdscan",
    title: "Every step is on testnet",
    device: "desktop",
    page: "testnet.ccdscan.io, the transactions from docs/testnet-run.md",
    action: "Open the claim transaction, then the proof audit record, then the release. About four seconds on each.",
    from: 100,
    dur: 14,
    zoom: [
      { t: 0, x: 0.5, y: 0.5, s: 1 },
      { t: 1.5, x: 0.45, y: 0.4, s: 1.5 },
      { t: 6, x: 0.45, y: 0.55, s: 1.5 },
      { t: 10.5, x: 0.45, y: 0.7, s: 1.5 },
      { t: 13.3, x: 0.5, y: 0.5, s: 1 },
    ],
    pointer: [
      { t: 0, x: 0.7, y: 0.7 },
      { t: 4.6, x: 0.4, y: 0.5, click: true },
      { t: 9.2, x: 0.4, y: 0.62, click: true },
    ],
  },
];

/** The Concordium components, each on screen for at least 3 seconds. */
export const COMPONENTS = [
  { name: "Concordium ID", what: "zero-knowledge proof", where: "The heir approves one proof in the Concordium ID app. It shows Balcon the document number and nothing else from their ID." },
  { name: "Sponsored transactions", what: "fees paid by Balcon", where: "Setting up, saving valuables and one-tap check-ins cost the owner no transaction fees." },
  { name: "x402", what: "payments in CCD", where: "The setup and yearly fee are paid in CCD, in one transfer to the executor." },
  { name: "Agent Registry", what: "Verified badge", where: "Balcon's executor is listed with its Agent Card, so anyone can see which agent acts for the owner." },
] as const;
export const COMPONENTS_FROM = 114;
export const COMPONENT_DUR = (135 - COMPONENTS_FROM) / COMPONENTS.length;

/**
 * The voiceover, one ElevenLabs clip per line, each starting at its time.
 * docs/video-script.md has the same lines.
 */
export const VOICEOVER = [
  { id: "vo01", at: 0.6, text: "Most of what we own lives in our heads." },
  { id: "vo02", at: 5, text: "Which bank, which drawer, which app, which password." },
  { id: "vo03", at: 10, text: "Savings can sit in a bank for years, and crypto can stay locked in a wallet nobody else can open." },
  { id: "vo04", at: 18, text: "When we're gone, that knowledge goes with us." },
  { id: "vo05", at: 25.5, text: "Balcon starts with you. Add each valuable, the person it's for, and a note sealed in your browser. You name your heir by their ID document number, and confirm it before you save." },
  { id: "vo06", at: 39.5, text: "Then you check in. One tap, signed by a key that never leaves your phone." },
  { id: "vo07", at: 48.5, text: "If the check-ins stop, Balcon notices." },
  { id: "vo08", at: 56.5, text: "Claims open, but nothing moves yet. The waiting period you chose gives you time to come back." },
  { id: "vo09", at: 64.5, text: "Your heir opens the Concordium ID app and approves one proof. Balcon compares the document number with your record. If it differs, nothing is handed over." },
  { id: "vo10", at: 78.5, text: "When the waiting period ends, the contract releases the valuable to your heir's own account." },
  { id: "vo11", at: 88.5, text: "Then the handover plan opens, with your note and the steps to collect what's held elsewhere." },
  { id: "vo12", at: 100.5, text: "Each step leaves a record on the Concordium testnet, from the claim to the release. Anyone can look them up." },
  { id: "vo13", at: 114.5, text: "Concordium ID: a zero-knowledge proof that shows Balcon only the document number." },
  { id: "vo14", at: 119.8, text: "Sponsored transactions: Balcon pays the network fees, so you never need CCD to check in." },
  { id: "vo15", at: 125, text: "x402: the setup and yearly fee, paid in CCD in one transfer." },
  { id: "vo16", at: 130.3, text: "And the Agent Registry, where Balcon's executor is listed and marked Verified." },
  { id: "vo17", at: 137.5, text: "Balcon. Everything you leave reaches the right person." },
] as const;
