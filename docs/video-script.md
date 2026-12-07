# Video script: 2 minutes 30 seconds

1920 by 1080, 30 fps, light mode only. Built in Remotion from `video/src/promo/`: the timings below come from `video/src/promo/timeline.ts`. Four chapters, Problem, How it works, Proof and Balcon, with a segmented brass chapter bar along the bottom throughout. Brand fonts (Instrument Serif, Geist, Geist Mono) and the site's colours only.

Preview with placeholders: `video/out/promo-preview.mp4` (`npm run promo:preview` in `video/`, not committed). Each placeholder says what to record and for how long.

## Voiceover (ElevenLabs)

Plain and warm, one calm voice, no music under the words. Generate each line as its own clip, name it as shown (for example `vo01.mp3`), put it in `video/public/vo/` and list it in `video/src/promo/media.ts`. Each clip starts at its time; a clip that runs long can be sped up a little in ElevenLabs or the line trimmed.


### Problem, 0:00 to 0:25

- **0:00.6** `vo01`: "Most of what we own lives in our heads."
- **0:05.0** `vo02`: "Which bank, which drawer, which app, which password."
- **0:10.0** `vo03`: "Savings can sit in a bank for years, and crypto can stay locked in a wallet nobody else can open."
- **0:18.0** `vo04`: "When we're gone, that knowledge goes with us."

### How it works, 0:25 to 1:40

- **0:25.5** `vo05`: "Balcon starts with you. Add each valuable, the person it's for, and a note sealed in your browser. You name your heir by their ID document number, and confirm it before you save."
- **0:39.5** `vo06`: "Then you check in. One tap, signed by a key that never leaves your phone."
- **0:48.5** `vo07`: "If the check-ins stop, Balcon notices."
- **0:56.5** `vo08`: "Claims open, but nothing moves yet. The waiting period you chose gives you time to come back."
- **1:04.5** `vo09`: "Your heir opens the Concordium ID app and approves one proof. Balcon compares the document number with your record. If it differs, nothing is handed over."
- **1:18.5** `vo10`: "When the waiting period ends, the contract releases the valuable to your heir's own account."
- **1:28.5** `vo11`: "Then the handover plan opens, with your note and the steps to collect what's held elsewhere."

### Proof, 1:40 to 2:15

- **1:40.5** `vo12`: "Each step leaves a record on the Concordium testnet, from the claim to the release. Anyone can look them up."
- **1:54.5** `vo13`: "Concordium ID: a zero-knowledge proof that shows Balcon only the document number."
- **1:59.8** `vo14`: "Sponsored transactions: Balcon pays the network fees, so you never need CCD to check in."
- **2:05.0** `vo15`: "x402: the setup and yearly fee, paid in CCD in one transfer."
- **2:10.3** `vo16`: "And the Agent Registry, where Balcon's executor is listed and marked Verified."

### Balcon, 2:15 to 2:30

- **2:17.5** `vo17`: "Balcon. Everything you leave reaches the right person."

## Pictures

### Problem, 0:00 to 0:25

- 0:00 Large kinetic type on cream, word by word: "Most of what we own lives in our heads."
- 0:08 Cut-paper pieces float in and drift: a key, a drawer, a phone, gold. They fade at 0:16.
- 0:17 "When we're gone, that knowledge goes with us."

### How it works, 0:25 to 1:40

Each clip sits in a browser window (desktop) or a phone frame, with a caption naming the moment. The camera eases in on the moment that matters and back out; clicks ring in brass.

- 0:25 **Name who receives it** (`r1-valuables`, 14 s)
- 0:39 **One tap to check in** (`r2-checkin`, 9 s)
- 0:48 **The check-ins stop** (`r3-stopped`, 8 s)
- 0:56 **A waiting period you choose** (`r4-waiting`, 8 s)
- 1:04 **The heir proves it's them** (`r5-idapp`, 14 s)
- 1:18 **Released to the right person** (`r6-release`, 10 s)
- 1:28 **The handover plan opens** (`r7-plan`, 12 s)

### Proof, 1:40 to 2:15

- 1:40 **Every step is on testnet** (`r8-ccdscan`, 14 s): the real transactions on testnet.ccdscan.io.
- 1:54 **Concordium ID**, zero-knowledge proof (5.25 s): The heir approves one proof in the Concordium ID app. It shows Balcon the document number and nothing else from their ID.
- 1:59 **Sponsored transactions**, fees paid by Balcon (5.25 s): Setting up, saving valuables and one-tap check-ins cost the owner no transaction fees.
- 2:04 **x402**, payments in CCD (5.25 s): The setup and yearly fee are paid in CCD, in one transfer to the executor.
- 2:10 **Agent Registry**, Verified badge (5.25 s): Balcon's executor is listed with its Agent Card, so anyone can see which agent acts for the owner.

### Balcon, 2:15 to 2:30

- 2:15 The loop mark draws itself, then "Everything you leave reaches the right person." and trybalcon.vercel.app.

## Recordings to capture

Desktop: Chrome on the PC, browser viewport 1920 by 1080, 60 fps, page zoom 100 percent, light theme, with the mouse pointer visible. Phone: the screen recorder on the phone itself, portrait at native resolution, light theme. Record each a few seconds longer than listed; the composition uses the first seconds, so start on the first frame shown. Save as MP4 (H.264) in `video/public/rec/` and set the file name in `video/src/promo/media.ts`. After swapping in a clip, check its zoom points in `timeline.ts` (fractions of the screen, from the top left) still land on the right button.

| Clip | Device | Page | Action | Length |
|---|---|---|---|---|
| `r1-valuables` | Desktop | /app, connected with Concordium Wallet for Web, passkey logged in | Type "Demo gold", choose held elsewhere, type the heir's ID document number, press Review, read the confirmation of the number, confirm, then Save all with one signature. | 14 s, record 18 s |
| `r2-checkin` | Phone | /app on the phone, one-tap check-in set up on this device | Tap Check in. Hold on "Checked in." until the transaction hash shows. | 9 s, record 13 s |
| `r3-stopped` | Desktop | /app, check-in panel, demo timings (3 minutes) | Leave it running: the countdown reaches zero and the panel says the check-in was due. No clicks. | 8 s, record 12 s |
| `r4-waiting` | Desktop | /heir, the claim number filled in, claims opened | Press Open claims; show "Claims open" with the date the waiting period ends. | 8 s, record 12 s |
| `r5-idapp` | Phone | Concordium ID app on the phone, after scanning the QR code from /heir | Show the proof request from Balcon, then tap Approve. Personal fields blurred. | 14 s, record 18 s |
| `r6-release` | Desktop | /heir after the waiting period | Show "Claim confirmed" with its three transactions, then "Handed over" and the payout account. | 10 s, record 14 s |
| `r7-plan` | Desktop | /heir, handover plan for Demo gold | Scroll slowly through the note, the steps and the letter to the bank; stop on "Logged on-chain". | 12 s, record 16 s |
| `r8-ccdscan` | Desktop | testnet.ccdscan.io, the transactions from docs/testnet-run.md | Open the claim transaction, then the proof audit record, then the release. About four seconds on each. | 14 s, record 18 s |

## Before the final render

- The Agent Registry line says the executor is listed and marked Verified. Say it only once the registration from the Agent Card runbook is done and the badge shows; otherwise change `vo16` and the Agent Registry card in `timeline.ts`.
- Every hash shown is a real testnet transaction from docs/testnet-run.md. Demo notes are fake data only.
- No real identity data on screen: blur the ID app's personal fields; show only the last two characters of the document number, as Balcon does.
- Render the final cut with `npm run promo` in `video/` (writes `video/out/balcon.mp4`).
