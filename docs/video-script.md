# Video script: 2 minutes 7 seconds

1920 by 1080, 30 fps, light mode only. Built in Remotion from `video/src/promo/`; every time below comes from `video/src/promo/timeline.ts`. Four chapters, Problem, How it works, Proof and Balcon, with a segmented brass chapter bar along the bottom throughout. Brand fonts (Instrument Serif, Geist, Geist Mono), the site's ink and brass, and the loop mark. No music.

The heir's scenes from 0:59.6 to 1:11.6 and the handover plan at 1:17.4 are real phone recordings and screenshots from the testnet runs of 8 and 9 Dec 2026, in a phone frame. The other app scenes are the real Balcon web app: `apps/web` was built and driven in a browser with the data of testnet run 2 (contract <13329,0>, 8 Dec 2026), and its rendered screens are stored in `video/src/promo/screens/` with the app's own stylesheet in `video/public/app/app.css`. The video shows those screens in a plain browser window or phone frame, with the camera easing in on the moment the voice names.


Preview: `npm run promo:preview` in `video/` (writes `video/out/promo-preview.mp4`). Final: `npm run promo` (writes `video/out/balcon.mp4`). Neither file is committed.

## Voiceover

One file, `video/public/vo/balcon-vo-v2.mp3` (125.75 s, about -17 LUFS), not committed. Each cut sits about 0.1 s before the first word of its phrase, taken from word timings of the recording; the video ends 1.5 s after the voice, on the mark. To retime after a new take, change only the numbers in `CUE` in `timeline.ts`.

1. **0:00** "Most of what we own lives in our heads. Which bank? Which drawer? Which app? Which password? Savings can sit in a bank for years, and crypto can stay locked in a wallet nobody else can open. When we're gone, that knowledge goes with us."
2. **0:23.5** "Balcon starts with you. Add each valuable, the person it's for, and a note sealed in your browser. You name your heir by their ID document number and confirm it before you save."
3. **0:36.3** "Then you check in. One tap, signed by a key that never leaves your phone. Balcon reminds you on Telegram before each deadline."
4. **0:46.1** "If the check-ins stop, Balcon opens the claims on its own and tells your heir on Telegram. Nothing moves yet. The waiting period you chose gives you time to come back."
5. **0:59.6** "Your heir opens the Concordium Wallet app and approves one proof. Balcon compares the document number with your record. If it differs, nothing is handed over."
6. **1:11.6** "When the waiting period ends, the contract releases the valuable to your heir's own account. Then the handover plan opens, with your note and the steps to collect what's held elsewhere."
7. **1:24.0** "Each step leaves a record on the Concordium testnet, from the claim to the release. Anyone can look them up."
8. **1:32.5** "Concordium ID. A zero-knowledge proof that shows Balcon only the document number and the account to pay. Sponsored transactions. Balcon pays the network fees, so you never need CCD to check in. x402. The setup and yearly fee, paid in CCD in one transfer. And the Agent Registry, where Balcon's executor is listed and marked verified."
9. **2:01.8** "Balcon. Everything you leave reaches the right person."

## Pictures

One idea on screen at a time, short cuts, quick eased transitions. Time passing is shown by a cut or a clock running quickly, never by a speed label.

### Problem, 0:00 to 0:23.5

- 0:00 Kinetic type, word by word with the voice: "Most of what we own lives in our heads."
- 0:04.6 One question per cut, each with a cut-paper piece: "Which bank?" (gold), 0:06.2 "Which drawer?" (a drawer), 0:08.0 "Which app?" (a phone), 0:09.9 "Which password?" (a key).
- 0:12.2 "Savings can sit in a bank for years," (gold), then 0:14.9 "and crypto can stay locked in a wallet nobody else can open." (a locked wallet).
- 0:19.6 Kinetic type, word by word: "When we're gone, that knowledge goes with us."

### How it works, 0:23.5 to 1:24.0

- 0:23.5 Setup, step 3 of 4: "Add your valuables".
- 0:25.4 "Demo gold" typed; 0:26.6 the camera moves to the heir; 0:27.7 down to the note, typed (demo text).
- 0:30.6 The heir's ID document number typed; only its last two characters show (•••••••42).
- 0:33.0 "Balcon will match the heir by exactly this value"; 0:34.1 Confirm and add.
- 0:35.0 "Created as number 13329".
- 0:36.3 Phone: the one-tap Check in; the tap lands on "tap" at 0:38.3.
- 0:38.7 "Checked in.", then the camera pulls back to the whole phone.
- 0:42.5 Telegram, "A reminder before each deadline": a real screenshot of the owner's chat with the bot on 8 Dec 2026: "You're connected. Balcon will remind you here before each check-in deadline.", then "You missed your check-in deadline" and "Claims are open", each with Open Balcon.
- 0:46.1 A clock runs to the 11:00:03 deadline; the owner's check-in panel goes from "less than a minute left" to overdue.
- 0:47.7 The clock runs on to 11:00:45: claims opened by Balcon's agent, as in run 2.
- 0:50.0 Telegram, "The heir hears from Balcon": the same screenshot, edited to show the heir's side: the bot's heir messages word for word from `services/backend/src/telegram.ts`, "You're connected. If anything is ever left to you, Balcon will message you here." and "Something was left to you. Open Balcon to receive it or to decline it.", with Accept and Decline.
- 0:52.4 The heir page: claims open, nothing handed over yet.
- 0:55.0 Owner wins: the owner's real screenshot again, with "Claims are open because a check-in was missed. If you're fine, check in on Balcon now to close them." Beside it the clock runs to 11:01:21, the owner checks in, and "The claim is cancelled".
- 0:59.6 Phone recording, run 11: the heir page with the Concordium Wallet connected; Claim this valuable is tapped.
- 1:02.0 Phone recording, run 11: the Concordium Wallet's verification request from Balcon, Identity document number (masked), Approve.
- 1:04.6 Phone recording, run 11: "Checking your proof and confirming your claim on-chain."; 1:06.5 phone screenshot: "Claim confirmed", with the payout account and the proof request, proof check and claim hashes.
- 1:08.0 Phone recording, run 11: a different identity: "Your proof does not match the owner's record for this valuable."
- 1:11.6 The clock reaches 11:07:21: the waiting period ends.
- 1:13.3 "Everything handed over"; Open handover plan is tapped.
- 1:17.4 Phone screenshot, run 12: the handover plan for valuable 2 of 2, the owner's demo note in its first step, then the steps.

### Proof, 1:24.0 to 2:01.8

- 1:24.0 "Each step leaves a record", Concordium testnet, the steps of run 2 with their UTC times, each with its full transaction hash and a tick: setup and first year paid with x402 (10:54:55), valuables saved (10:57:33), claims opened by Balcon's agent (11:00:45), the owner checked in and the claim was cancelled (11:01:21), a wrong document number refused (11:04:57), the heir's proof checked and recorded (11:05:15), claim (11:05:21), release of 10 CCD to the heir (11:07:43), handover plan logged (11:08); 1:27.1 the claim and the release light up.
- 1:29.8 Under the list: anyone can look them up, testnet.ccdscan.io.
- 1:32.5 **Concordium ID**; 1:34.2 a zero-knowledge proof; Balcon sees only the document number •••••••42 and the account to pay.
- 1:40.2 **Sponsored transactions**; 1:42.3 Balcon pays the network fees; no CCD needed to check in.
- 1:47.7 **x402**; 1:49.9 setup and yearly fee, paid in CCD; one transfer. Beside it the real Concordium Wallet for Web signature request from Balcon's setup page: TransferWithMemo, 1,500 CCD to Balcon's executor with the balcon-passkey memo, estimated fee 6.155927 CCD; Sign & Submit is pressed and the payment's hash appears, `ee82948e256c1745f66845279b386850cccd7c26077adb8b8279f44ca994e258`, finalized on testnet.
- 1:54.9 **Agent Registry**; 1:56.8 Balcon's agent, listed, agent 1978; 1:59.2 the Verified badge.

### Balcon, 2:01.8 to 2:07

- The loop mark draws itself, then "Everything you leave reaches the right person." and trybalcon.vercel.app; it holds 1.5 s after the voice ends.

## Rules

- The record list shows each step's full transaction hash, read back from testnet.ccdscan.io, as in docs/testnet-run.md. Demo notes are fake data only.
- No personal data: the typed document number shows only its last two characters, and in the phone recordings it is covered with dots. The Wallet's account list is never shown.
- The wallet scene is a screenshot of the real Concordium Wallet for Web, built from Concordium's source and driven through Balcon's own setup page on testnet (`video/public/rec/wallet-x402.png`).
- Telegram: the owner's chat is a real screenshot (`video/public/rec/tg-owner.jpg`); the heir's chat is that screenshot edited to show the bot's heir messages, word for word (`video/public/rec/tg-heir.png`). Set in `video/src/promo/telegram.ts`.
