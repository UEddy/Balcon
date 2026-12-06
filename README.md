# Balcon

Balcon is an estate vault on Concordium testnet. This README is a working draft; the full version comes with the end-to-end demo.

## Limits

- Concordium ID proofs travel over WalletConnect. `@walletconnect/sign-client`, pulled in by Concordium's `@concordium/wallet-connectors`, is under the WalletConnect Community License from Reown, Inc. It is royalty-free for development and non-commercial use; Reown may require a paid commercial licence above usage thresholds it sets.
- `@walletconnect/modal` is deprecated by its publisher in favour of Reown AppKit. Balcon does not depend on it directly: it comes in through Concordium's `@concordium/wallet-connectors` 0.10.0.
- An heir's Concordium credential must be valid beyond the current month. The Concordium SDK treats a credential as expired from the start of its expiry month, so a claim made during that month is refused.

## Sealed notes

Each valuable can carry a note for the heir: where it is, who holds it, what to bring. The owner writes it in the dashboard and it is sealed in the browser before it is sent.

- **Encryption:** ECDH on P-256 with a fresh key per note, HKDF-SHA256, then AES-256-GCM. The network, contract index, subindex and the heir's nominee commitment are bound in as additional data, so a note cannot be moved to another contract or another heir. Format: `BALCONN1`, the 65-byte ephemeral public key, a 12-byte nonce, then ciphertext and tag.
- **On-chain:** only the SHA-256 of the sealed note, as the item's `sealed_hash`, in the same single `editItems` call.
- **Opening:** the backend opens a note only after the item's on-chain release, only for the heir it was released to, and only if the stored bytes hash to the on-chain `sealed_hash`.
- **Honest limit:** the droplet holds the notes key (`BALCON_NOTES_KEY`), so it can technically decrypt any stored note. The release check is enforced in code, not by cryptography. Splitting that key or moving it to hardware is on the path to mainnet in PLAN.md.
- **Handover plan:** once a valuable is released, the heir's browser (holding the access token issued when the claim was confirmed) opens a plan: steps and a letter draft. The wording comes from `openai/gpt-oss-120b` on Groq, called with plain `fetch`, or from a fixed template if no `GROQ_API_KEY` is set or the call fails. The model receives only the valuable's kind (CCD kept by the contract, or held elsewhere) and whether a note exists, and writes with placeholders. The droplet fills in the decrypted note, amount, payout account and release transaction after the response. **Note contents never leave the droplet:** no note text, heir name, document number, commitment input or account address is ever sent to the model provider, and `services/backend/test/handover.test.ts` fails if a request body to Groq holds any of them. The model has no tools; its output is parsed against a strict schema and shown as plain text. The first opening of each plan is logged on-chain with `register_data`: the SHA-256 of a record naming the contract, the valuable, the model and the template, never the note.
- **No secrets:** the dashboard blocks notes that write out a seed phrase, private key, password or PIN. Saying where they are kept is fine. The owner can replace a note but cannot read it back. Demo notes are fake data only.

## Liveness watch

The owner dashboard re-checks the check-in deadline every 15 seconds and warns as it nears: "check in soon" once a quarter of the interval is left, "check in now" at a tenth, and a plain alert once the deadline has passed (the contract then refuses one-tap check-ins, so only the wallet works). It also says when the next check-in must come from the wallet because one-tap check-ins are used up, and one tap before that. Once claims are open it says how many valuables are claimed and when the first handover is due, and that a wallet check-in cancels every claim not yet handed over. On testnet these warnings show in the dashboard only: no email or outreach.

## Fees: x402 on Concordium

Pricing per owner account: a one-time setup fee of 1,000 CCD and a yearly fee of 500 CCD. The first payment is one transfer of both, 1,500 CCD (about $5 at the time of writing); renewals are the yearly fee only, and each adds one year from the later of today or the current end date. The CCD amounts are re-set as CCD moves; mainnet will charge in a stablecoin. The amounts are `BALCON_SETUP_FEE_MICROCCD` and `BALCON_YEARLY_FEE_MICROCCD` on the backend.

- **Setup fee, once:** the executor's setup and the on-chain fees it pays for your heirs' claims, attestations and releases.
- **Yearly fee:** Balcon pays the fees for your edits and check-ins, and the executor watches your check-ins.

The owner pays over x402 in CCD, following Concordium's x402 integration flow.

1. `POST /api/owners/<account>/year` without payment answers `402` with the payment requirements (x402 version 2), in the JSON body and base64 in the `PAYMENT-REQUIRED` header: scheme `exact-txhash`, network `ccd:4221332d34e1694168c2a0c0b3fd0f27` (Concordium testnet), asset `CCD`, the amount due in microCCD (setup plus the first year for a new owner, else one year), and the executor account as `payTo`. `extra` states both amounts, whether this payment includes the setup fee, and what each covers.
2. The owner's wallet submits the CCD transfer and gets its transaction hash.
3. The client retries with a base64 Payment Payload in the `PAYMENT-SIGNATURE` header, as x402 version 2 defines (the backend also reads `X-PAYMENT`, the name in Concordium's guide): `{ "x402Version": 2, "accepted": <the requirements>, "payload": { "txHash": "<hash>" } }`.
   The scheme is named `exact-txhash` because its payload is the hash of a transfer the client already submitted; it is distinct from `@x402/concordium`'s `exact` scheme, whose payload is a signed transaction for the facilitator to submit.
4. The backend reads the transaction from the node and adds a year only when it is finalized, succeeded, is a transfer of exactly the amount due to the executor, was sent by that owner account, and has not been counted before. Showing the same payment again changes nothing, so retries are safe. The answer carries a base64 `PAYMENT-RESPONSE` settlement. `GET /api/owners/<account>/year` reports the end date.

**Passkey in the same step.** With the browser wallet, the dashboard creates the passkey first and the fee transfer carries a memo: the CBOR text `balcon-passkey:` followed by SHA-256 of the passkey's registration challenge. The backend links the passkey only if the finalized transfer came from that account with exactly that memo, so paying also proves the account and logs in. The mobile wallet cannot send a transfer with a memo over WalletConnect (its handler accepts plain transfers, contract calls and token updates only), so mobile owners pay with a plain transfer and link the passkey with one wallet message signature.

**What a lapsed year changes.** Only sponsored edits (`editItems`, `addItem`, `updateItem`, `deposit`), new estates, and new heir or note uploads pause until renewal. Check-ins (wallet or one-tap), withdraw, setting the heartbeat key, heir claims, attest and release never read the year and keep working; `services/backend/test/lapsed.test.ts` runs each of them for a lapsed owner.

**Owner setup: three wallet moments, then none.** (1) Pay the setup fee and the first year in one transfer; with the browser wallet this also links the passkey. (2) Set up, which also sets this device's one-tap check-in key in the same signature. (3) Save all valuables, with their sealed notes and heirs, in one `editItems` call. After that the owner logs in with the passkey and checks in with one tap. The heir never touches a wallet.
