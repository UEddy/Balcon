/**
 * The promo's timeline, in seconds, at 1920 by 1080 and 30 fps. One source
 * for the composition, the chapter bar and docs/video-script.md.
 *
 * Every cut sits on the voiceover, video/public/vo/balcon-vo.mp3 (124.5 s).
 * The times below are where each spoken phrase starts, found with silence
 * detection (ffmpeg silencedetect, about -40 dB, pauses of 0.3 s or more).
 * To retime after a new take, change these numbers only.
 */
export const FPS = 30;
export const s = (sec: number) => Math.round(sec * FPS);

export const VO_FILE = "vo/balcon-vo.mp3";
export const VO_LENGTH = 124.52;
/** The final mark holds this long after the voice ends. */
export const HOLD = 1.5;
export const TOTAL = VO_LENGTH + HOLD;

/** Where each phrase of the voiceover starts. */
export const CUE = {
  // 1. Most of what we own lives in our heads...
  heads: 0,
  lives: 2.02,
  bank: 4.68,
  drawer: 6.36,
  app: 8.24,
  password: 10.12,
  savings: 12.32,
  crypto: 15.26,
  gone: 19.8,
  // 2. Balcon starts with you...
  starts: 23.54,
  add: 25.58,
  nameHeir: 30.74,
  confirm: 36.52,
  // 3. Check in with one tap...
  checkIn: 38.16,
  deviceKey: 42.54,
  reminder: 46.26,
  // 4. If check-ins stop...
  stop: 50.06,
  opens: 52.82,
  tellsHeir: 55.06,
  // 5. Nothing moves yet...
  nothingMoves: 59.64,
  comeBack: 64.66,
  // 6. The heir approves one proof...
  proof: 68.1,
  compares: 71.82,
  differs: 77.56,
  nothingHanded: 79.56,
  // 7. The contract releases the valuable...
  release: 84.06,
  // 8. The handover plan opens...
  plan: 89.92,
  // 9. Every step is on Concordium testnet, then four beats.
  testnet: 98.9,
  beatId: 106.36,
  beatSponsored: 108.88,
  beatX402: 110.5,
  beatRegistry: 113.96,
  // 10. Balcon. Everything you leave reaches the right person.
  balcon: 120.62,
  line: 121.88,
} as const;

export const CHAPTERS = [
  { key: "problem", label: "Problem", from: 0, to: CUE.starts },
  { key: "how", label: "How it works", from: CUE.starts, to: CUE.testnet },
  { key: "proof", label: "Proof", from: CUE.testnet, to: CUE.balcon },
  { key: "balcon", label: "Balcon", from: CUE.balcon, to: TOTAL },
] as const;

/** The voiceover, sentence by sentence, as docs/video-script.md has it. */
export const VOICEOVER = [
  { at: CUE.heads, text: "Most of what we own lives in our heads. Which bank, drawer, app, password. Savings in a bank, crypto locked in a wallet. When we're gone, that knowledge goes with us." },
  { at: CUE.starts, text: "Balcon starts with you: add a valuable, the heir, a sealed note; name the heir by ID document number and confirm it." },
  { at: CUE.checkIn, text: "Check in with one tap, signed by a device key. Balcon reminds you on Telegram before each deadline." },
  { at: CUE.stop, text: "If check-ins stop, Balcon opens the claims on its own and tells your heir on Telegram." },
  { at: CUE.nothingMoves, text: "Nothing moves yet; the waiting period gives the owner time to come back." },
  { at: CUE.proof, text: "The heir approves one proof in the Concordium ID app; Balcon compares the document number; if it differs, nothing is handed over." },
  { at: CUE.release, text: "The contract releases the valuable to the heir's own account." },
  { at: CUE.plan, text: "The handover plan opens with the note and steps." },
  { at: CUE.testnet, text: "Every step is on Concordium testnet. Concordium ID. Sponsored transactions. x402. Agent Registry, with the Verified badge." },
  { at: CUE.balcon, text: "Balcon. Everything you leave reaches the right person." },
] as const;
