# Video script: 2 minutes 6 seconds

1920 by 1080, 30 fps, light mode only. Built in Remotion from `video/src/promo/`; every time below comes from `video/src/promo/timeline.ts`. Four chapters, Problem, How it works, Proof and Balcon, with a segmented brass chapter bar along the bottom throughout. Brand fonts (Instrument Serif, Geist, Geist Mono), the site's ink and brass, and the loop mark. No music.

Nothing is screen-recorded. The app scenes are the real Balcon web app: `apps/web` was built and driven in a browser with the testnet run's data, and its rendered screens are stored in `video/src/promo/screens/` with the app's own stylesheet in `video/public/app/app.css`. The video shows those screens in a plain browser window or phone frame, with the camera easing in on the moment that matters.

Preview: `npm run promo:preview` in `video/` (writes `video/out/promo-preview.mp4`, not committed). Final: `npm run promo` (writes `video/out/balcon.mp4`).

## Voiceover

One file, `video/public/vo/balcon-vo.mp3` (124.5 s). Every cut sits on the start of a spoken phrase, found with silence detection; the video ends 1.5 s after the voice, on the mark. To retime after a new take, change only the numbers in `CUE` in `timeline.ts`.

1. **0:00** "Most of what we own lives in our heads. Which bank, drawer, app, password. Savings in a bank, crypto locked in a wallet. When we're gone, that knowledge goes with us."
2. **0:23.5** "Balcon starts with you: add a valuable, the heir, a sealed note; name the heir by ID document number and confirm it."
3. **0:38.2** "Check in with one tap, signed by a device key. Balcon reminds you on Telegram before each deadline."
4. **0:50.1** "If check-ins stop, Balcon opens the claims on its own and tells your heir on Telegram."
5. **0:59.6** "Nothing moves yet; the waiting period gives the owner time to come back."
6. **1:08.1** "The heir approves one proof in the Concordium ID app; Balcon compares the document number; if it differs, nothing is handed over."
7. **1:24.1** "The contract releases the valuable to the heir's own account."
8. **1:29.9** "The handover plan opens with the note and steps."
9. **1:38.9** "Every step is on Concordium testnet." Then four beats: Concordium ID, Sponsored transactions, x402, Agent Registry with the Verified badge.
10. **2:00.6** "Balcon. Everything you leave reaches the right person."

## Pictures

One idea on screen at a time, short cuts, quick eased transitions. Time passing is shown by a cut or a clock running quickly, never by a speed label.

### Problem, 0:00 to 0:23.5

- 0:00 Kinetic type: "Most of what we own lives in our heads."
- 0:04.7 One word per cut, each with a cut-paper piece: "Which bank," (gold), "drawer," (a drawer), "app," (a phone), "password." (a key).
- 0:12.3 "Savings in a bank," (gold), then 0:15.3 "crypto locked in a wallet." (a locked wallet).
- 0:19.8 Kinetic type: "When we're gone, that knowledge goes with us."

### How it works, 0:23.5 to 1:38.9

- 0:23.5 Setup, step 3 of 4: "Add your valuables".
- 0:25.6 "Demo gold" typed, then the sealed note (demo text).
- 0:30.7 The heir's ID document number typed; only its last two characters show (•••••••42).
- 0:33.7 "Balcon will match the heir by exactly this value".
- 0:36.5 Confirm and add, then "Created as number 13283", with the create and save transactions.
- 0:38.2 Phone: one-tap Check in, then "Checked in." with transaction e30ad17b...acdc15; the camera closes in on the hash.
- 0:46.3 Phone, a chat with @trybalconbot: the bot's reminder, "Your check-in deadline is close: 2026-12-07 17:20 UTC. Check in on Balcon so nothing opens to your heirs." with Open Balcon.
- 0:50.1 A clock runs to the 17:20:49 deadline; the owner's check-in panel goes from "less than a minute left" to overdue.
- 0:52.8 The clock runs on to 17:21:11; the panel says the check-ins stopped and heirs can claim.
- 0:55.1 The heir's phone, @trybalconbot: "Something was left to you. Open Balcon to receive it or to decline it." with Accept and Decline. No amount, no item.
- 0:59.6 The heir page: claims open since 17:21:11.
- 1:04.7 The clock runs through the 2 minute waiting period over the owner's panel, which still lets the owner check in and cancel every claim.
- 1:08.1 The heir page's Concordium ID QR code.
- 1:11.8 "Open the Concordium ID app and approve the request.", then the heir page's own line: the document number goes only to Balcon, which checks it against the owner's sealed record.
- 1:15.4 "Claim confirmed" with the payout account and the on-chain record (placeholders).
- 1:17.6 A different document: "Your proof does not match the owner's record for this valuable."
- 1:24.1 "Everything handed over": the valuable is handed over; Open handover plan.
- 1:29.9 The handover plan scrolls: the note, the steps, the letter draft, "Logged on-chain".

### Proof, 1:38.9 to 2:00.6

- 1:38.9 Every step is on testnet: contract 13283, created, saved, one-tap check-in, claims opened by Balcon at 17:21:11 after the 17:20:49 deadline, then the proof request, claim and release (placeholders).
- 1:46.4 **Concordium ID**, zero-knowledge proof: document number •••••••42.
- 1:48.9 **Sponsored transactions**, fees paid by Balcon: created c8fe11af...43e73137.
- 1:50.5 **x402**, payments in CCD: the payment transaction (placeholder).
- 1:54.0 **Agent Registry**, Verified badge: agent 1978, badge JyP9XQ1VyQ8dYhJ51Hg2x, register 012b782a...032644d7, setAgentWallet d7570a2a...d7ec6215.

### Balcon, 2:00.6 to 2:06

- The loop mark draws itself, then "Everything you leave reaches the right person." and trybalcon.vercel.app; it holds 1.5 s after the voice ends.

## Placeholders to replace before the final render

These steps have not run yet, so the video shows a clearly marked placeholder instead of a transaction. Replace each with the real value in `video/src/promo/data.ts` and in `video/src/promo/screens/*.json`, and add it to docs/testnet-run.md:

- `PLACEHOLDER_X402_PAYMENT_TX`: the x402 payment.
- `PLACEHOLDER_HEIR_ACCOUNT`: the heir's payout account.
- `PLACEHOLDER_PROOF_REQUEST_TX`, `PLACEHOLDER_PROOF_CHECK_TX`, `PLACEHOLDER_CLAIM_TX`: the claim's on-chain record.
- `PLACEHOLDER_RELEASE_TX`: the release.
- `PLACEHOLDER_PLAN_LOG_TX`: the handover plan's log entry.

## Rules

- Every hash shown is from docs/testnet-run.md or a marked placeholder. Demo notes are fake data only.
- No personal data: the document number shows only its last two characters.
- The chat is a neutral layout of our own; only the bot's name and its own words appear, no Telegram logo, icons or artwork.
