# First full testnet run

One owner, one heir, everything on Concordium testnet at https://trybalcon.vercel.app.

- **Owner:** a new account in the Concordium Browser Wallet on your PC, set to Testnet, funded with Request CCD. Not the Executor or Sponsor account.
- **Heir:** the Concordium Wallet app on your phone, set to testnet, created from a seed phrase, with an account opened from the identity whose document number the owner enters. The ID app answers with an identity credential, which names no account to pay, so Balcon refuses it.
- **Demo timings:** check in at least every 3 minutes, waiting period 2 minutes, 2 device check-ins in a row.

Write each transaction hash into the table at the end as you go. Every hash can be looked up at https://testnet.ccdscan.io.

## 0. Prepare (5 minutes)

| Device | Account or app | Do | You should see |
| --- | --- | --- | --- |
| Phone | Concordium ID app or Concordium Wallet | Open the identity's details and note its **ID document number**, character for character. | The number. If the app does not show it, stop: the owner cannot name you as heir without it. |
| PC | Browser Wallet | Create a new account under your testnet identity, name it Owner, press Request CCD. | A balance of at least 1,520 CCD (1,500 for the fees, 10 for the CCD valuable, a little for the payment's own fee). Request again if lower. |
| PC | Browser Wallet | Make sure the network is Testnet and Owner is the selected account. | Owner selected. |

## 1. Connect the owner

| Device | Account or app | Do | You should see |
| --- | --- | --- | --- |
| PC browser | Browser Wallet, Owner | Open https://trybalcon.vercel.app/app (or the home page, **Get started**, then **Protect my valuables**), press **Browser wallet**, approve in the wallet. | The first-run setup opens at /app/setup/payment: "Set up Balcon", "Step 1 of 4", and the four steps Payment, Check-ins, Valuables, Review. |

## 2. Setup step 1: payment, with a passkey

| Device | Account or app | Do | You should see |
| --- | --- | --- | --- |
| PC browser | Browser Wallet, Owner | Press **Pay 1,500 CCD: 1,000 CCD setup, once, and 500 CCD for the first year (your wallet confirms once; this also sets up your passkey login)**. | First the browser asks to create a passkey for trybalcon.vercel.app: accept. Then the wallet shows a 1,500 CCD transfer to the executor with a memo: approve. |
| PC browser | | Wait for finalization (about 10 seconds). | "Protected until <date a year from now>. (payment <hash>)" and "Paid. Protected until <date>." Payment is ticked. Record the hash as **R2**. |

## 3. Setup steps 2 and 3: demo timings and two valuables

| Device | Account or app | Do | You should see |
| --- | --- | --- | --- |
| PC browser | Owner | Press **Next**. Under **Check in** choose **Demo: 3 minutes**; under **Waiting period** choose **Demo: 2 minutes**. Open **Advanced** and set **One-tap check-ins before your wallet is needed** to `2`. Press **Next**. | "Step 3 of 4", "Add your valuables". |
| PC browser | Owner | **Add a valuable:** Name `Demo CCD`, Kind **CCD kept safe by Balcon**, Amount `10`, Heir identified by **ID document number**, Heir's ID document number: the number from step 0, Note: `Fake demo note: this is a test payout.` Press **Review**, check the value shown, press **Confirm and add**. | "Demo CCD: 10 CCD; heir by ID document number ending <last two>; note sealed when you save". Nothing is sent to Balcon yet. |
| PC browser | Owner | **Add a valuable:** Name `Demo gold`, Kind **Held elsewhere**, same heir number, Note: `Fake demo note: one gold coin in safe box 12 at Example Bank, key with Aunt Test.` **Review**, **Confirm and add**, then **Next**. | "Review and save" with Demo: 3 minutes, Demo: 2 minutes, 2, and both valuables. |

## 4. Setup step 4: create and save

| Device | Account or app | Do | You should see |
| --- | --- | --- | --- |
| PC browser | Browser Wallet, Owner | Press **Create**. Approve in the wallet twice: first the set is created, then (after Balcon seals the notes and records the heirs) the two valuables are saved with 10 CCD. | The Valuables view at /app/valuables: "Created as number <N> (transaction <hash>), with your valuables saved (transaction <hash>). Keep this number for your heirs. One-tap check-in is ready on this device." Record **N** and the first hash as **R3**, the second as **R4**. The summary says 2 valuables saved, holding 10 CCD. |

The 3-minute clock starts at creation. If the check-in warning turns to "Check in now", open **Check in**, press the wallet check-in and carry on.

## 5. One-tap check-in

| Device | Account or app | Do | You should see |
| --- | --- | --- | --- |
| PC browser | Owner (passkey), no wallet | Open **Check in** in the sidebar (on a phone, the tab bar) and press **Check in** (the one-tap button, not the wallet one). | "Checked in. (<hash>)" and "This is your last one-tap check-in before your wallet is needed." The next check-in time moves to 3 minutes from now. No wallet pop-up. Record the hash as **R5**. |

## 6. Miss a check-in

| Device | Account or app | Do | You should see |
| --- | --- | --- | --- |
| PC browser | Owner | Do nothing for 3 minutes. Stay on the Check in view. | With 45 seconds left: "Check in soon". With 18 seconds left: "Check in now". After the deadline: "Your check-in was due by <time>. Your heirs can start claiming at any moment." |

## 7. The heir claims both valuables through the Concordium Wallet

Use the PC for the heir page and the phone only for the Concordium Wallet. This is the path proven in the phone test in `docs/concordium-wallet.md` and in run 11.

| Device | Account or app | Do | You should see |
| --- | --- | --- | --- |
| PC browser (any window) | none | Open https://trybalcon.vercel.app/heir, enter claim number **N**, press **Look up**. | Balcon opens claims itself within about 40 seconds of the missed deadline, so you will usually see each valuable with **Claim this valuable** already. If you see "The owner has missed a check-in." with an **Open claims** button instead, go to the next row. |
| PC browser | none | Only if the button shows: press **Open claims**. | "Claims are open. Transaction: <hash>". Record as **R7a**. Each valuable now has **Claim this valuable**. |
| Droplet over SSH | none | Only if Balcon opened claims itself: `journalctl -u balcon-backend --since "15 min ago" --no-pager \| grep "claims opened"` | `claims opened on <INDEX,0> after the check-in deadline passed: <hash>`. Record the hash as **R7a**. |
| PC browser and phone | Concordium Wallet | Press **Prove with Concordium Wallet**. A QR code appears. On the phone open the **Concordium Wallet**, tap its scan button and scan the code once. Approve the connection. | "Concordium Wallet connected." |
| PC browser and phone | Concordium Wallet | Next to **Demo CCD** press **Claim this valuable**. When the page says "Open your Concordium app and approve the request", approve the proof in the wallet with the account you want to receive into. | "Claim confirmed", the payout account (that wallet account) and three hashes: proof request, proof check, claim. Record as **R7b**, **R7c**, **R7d**. Under them: "Keep using this browser: it holds your key to the handover plan for this valuable." |
| PC browser and phone | Concordium Wallet | Same for **Demo gold**. | Three more hashes. Record as **R7e**, **R7f**, **R7g**. |

## 8. Release

| Device | Account or app | Do | You should see |
| --- | --- | --- | --- |
| PC browser | none | Wait 2 minutes after each claim, then press **Look up** again. | Both valuables say "handed over". |
| Droplet | SSH as root | Read the two release hashes from the log (block below). | Two lines "released item 0 ..." and "released item 1 ...". Record as **R8a**, **R8b**. |
| Phone | Concordium Wallet, or testnet.ccdscan.io | Check the payout account's balance. | 10 CCD more than before. |

On the droplet, over SSH as root:

```
journalctl -u balcon-backend --since "30 min ago" --no-pager | grep -E "released item|handover plan"
```

## 9. Open the handover plan

| Device | Account or app | Do | You should see |
| --- | --- | --- | --- |
| PC browser (the same browser that claimed) | none | Next to **Demo gold** press **Open handover plan**. | "Handover plan: Valuable 2 of 2": steps that start with your fake note, a letter draft with blanks like [your full name], who wrote the wording, and "Logged on-chain: <hash>". Record as **R9a**. |
| PC browser | none | Same for **Demo CCD**. | A plan saying 10 CCD was paid to your account in the release transaction. Record as **R9b**. |
| PC browser | none | Open **Demo gold**'s plan again. Under **Paperwork** press **Letter to the bank or custodian**. | A letter with your release transaction and blanks like [your full name], and no words from your note. "Recorded in the agent's log: <hash>". |
| PC browser | none | Under **Ask about this valuable** type `How do I collect it from Example Bank?` and press **Ask**. | An answer, then "What the assistant received:" with Example Bank shown as [removed], and an answer fingerprint. |

## Transaction record

Copy the finished table into `docs/testnet-run.md`.

| Ref | Step | Hash |
| --- | --- | --- |
| R1 | Module deployed | f7c8dc0e290f3ea098136ca2b2f3fff0ead2be8a73b90c1e7eb77b6dd825a8da |
| R2 | First payment: setup plus first year, passkey linked by memo | |
| R3 | Set up (contract number N = ) | |
| R4 | Two valuables saved in one editItems | |
| R5 | One-tap check-in (heartbeatCheckIn) | |
| R7a | Claims opened (openChallenge) | |
| R7b | Demo CCD: proof request anchor | |
| R7c | Demo CCD: proof check (audit record anchor) | |
| R7d | Demo CCD: claim (attestClaim) | |
| R7e | Demo gold: proof request anchor | |
| R7f | Demo gold: proof check | |
| R7g | Demo gold: claim | |
| R8a | Demo CCD released (10 CCD paid) | |
| R8b | Demo gold released | |
| R9a | Handover plan action log, Demo gold | |
| R9b | Handover plan action log, Demo CCD | |

## If something goes wrong

- **"Your year has ended" or no Pay button:** the fee settings are missing on the droplet. Check `/etc/balcon/backend.env`.
- **The passkey prompt never appears:** you are not on trybalcon.vercel.app exactly. Passkeys only work on that address.
- **Claim refused, "does not match the owner's record":** the number typed in step 4 differs from the identity's document number.
- **Claim refused, "expired or expires this month":** the test identity's credential must be valid beyond the current month.
- **"The Concordium ID app proves your identity but not an account to receive into":** use **Prove with Concordium Wallet** instead.
- **The wallet does not react to the QR code:** scan it from inside the wallet, not with the camera, and only once. As a fallback, open the heir page on the phone itself and press "On this phone? Open in Concordium Wallet".
