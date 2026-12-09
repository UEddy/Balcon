/**
 * The promo's timeline, in seconds, at 1920 by 1080 and 30 fps. One source
 * for the composition, the chapter bar and docs/video-script.md.
 *
 * Every cut sits on the voiceover, video/public/vo/balcon-vo-v2.mp3 (125.75 s).
 * The times below come from word timings of the recording (speech to text
 * with word timestamps, checked against the pauses in the audio).
 * To retime after a new take, change these numbers only.
 */
export const FPS = 30;
export const s = (sec: number) => Math.round(sec * FPS);

export const VO_FILE = "vo/balcon-vo-v2.mp3";
export const VO_LENGTH = 125.75;
/** The final mark holds this long after the voice ends. */
export const HOLD = 1.5;
export const TOTAL = VO_LENGTH + HOLD;

/** Where each phrase starts: each cut sits about 0.1 s before its first word. */
export const CUE = {
  // Most of what we own lives in our heads.
  heads: 0,
  bank: 4.6,
  drawer: 6.15,
  app: 8.0,
  password: 9.9,
  savings: 12.2,
  crypto: 14.9,
  gone: 19.6,
  // Balcon starts with you.
  starts: 23.45,
  add: 25.35,
  person: 26.55,
  note: 27.7,
  nameHeir: 30.55,
  confirm: 32.95,
  save: 34.1,
  // Then you check in.
  checkIn: 36.25,
  oneTap: 38.0,
  signed: 38.8,
  reminder: 42.45,
  // If the check-ins stop...
  stop: 46.05,
  opens: 47.7,
  tellsHeir: 49.95,
  nothingMoves: 52.35,
  comeBack: 55.0,
  // Your heir opens the Concordium Wallet app...
  proof: 59.55,
  approves: 61.95,
  compares: 64.55,
  differs: 67.95,
  // When the waiting period ends...
  waitEnds: 71.6,
  release: 73.25,
  plan: 77.35,
  planNote: 79.6,
  planSteps: 80.4,
  // Each step leaves a record on the Concordium testnet...
  records: 84.0,
  claimRelease: 87.05,
  lookUp: 89.8,
  // Concordium ID, Sponsored transactions, x402, Agent Registry.
  beatId: 92.45,
  idProof: 94.2,
  beatSponsored: 100.15,
  fees: 102.3,
  beatX402: 107.7,
  x402Fee: 109.85,
  beatRegistry: 114.85,
  listed: 116.8,
  verified: 119.2,
  // Balcon. Everything you leave reaches the right person.
  balcon: 121.8,
  line: 122.85,
} as const;

export const CHAPTERS = [
  { key: "problem", label: "Problem", from: 0, to: CUE.starts },
  { key: "how", label: "How it works", from: CUE.starts, to: CUE.records },
  { key: "proof", label: "Proof", from: CUE.records, to: CUE.balcon },
  { key: "balcon", label: "Balcon", from: CUE.balcon, to: TOTAL },
] as const;

/** The voiceover as recorded, sentence by sentence (docs/video-script.md has it too). */
export const VOICEOVER = [
  { at: CUE.heads, text: "Most of what we own lives in our heads. Which bank? Which drawer? Which app? Which password? Savings can sit in a bank for years, and crypto can stay locked in a wallet nobody else can open. When we're gone, that knowledge goes with us." },
  { at: CUE.starts, text: "Balcon starts with you. Add each valuable, the person it's for, and a note sealed in your browser. You name your heir by their ID document number and confirm it before you save." },
  { at: CUE.checkIn, text: "Then you check in. One tap, signed by a key that never leaves your phone. Balcon reminds you on Telegram before each deadline." },
  { at: CUE.stop, text: "If the check-ins stop, Balcon opens the claims on its own and tells your heir on Telegram. Nothing moves yet. The waiting period you chose gives you time to come back." },
  { at: CUE.proof, text: "Your heir opens the Concordium Wallet app and approves one proof. Balcon compares the document number with your record. If it differs, nothing is handed over." },
  { at: CUE.waitEnds, text: "When the waiting period ends, the contract releases the valuable to your heir's own account. Then the handover plan opens, with your note and the steps to collect what's held elsewhere." },
  { at: CUE.records, text: "Each step leaves a record on the Concordium testnet, from the claim to the release. Anyone can look them up." },
  { at: CUE.beatId, text: "Concordium ID. A zero-knowledge proof that shows Balcon only the document number and the account to pay. Sponsored transactions. Balcon pays the network fees, so you never need CCD to check in. x402. The setup and yearly fee, paid in CCD in one transfer. And the Agent Registry, where Balcon's executor is listed and marked verified." },
  { at: CUE.balcon, text: "Balcon. Everything you leave reaches the right person." },
] as const;
