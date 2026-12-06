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
- **No secrets:** the dashboard blocks notes that write out a seed phrase, private key, password or PIN. Saying where they are kept is fine. The owner can replace a note but cannot read it back. Demo notes are fake data only.

## Setup fee: x402 on Concordium

The owner pays the executor's setup fee over x402 in CCD, following Concordium's x402 integration flow.

1. `POST /api/estates/<index>/<subindex>/setup` without payment answers `402` with the payment requirements (x402 version 2), in the JSON body and base64 in the `PAYMENT-REQUIRED` header: scheme `exact-txhash`, network `ccd:4221332d34e1694168c2a0c0b3fd0f27` (Concordium testnet), asset `CCD`, the fee in microCCD, and the executor account as `payTo`.
2. The owner's wallet submits the CCD transfer and gets its transaction hash.
3. The client retries with a base64 Payment Payload in the `PAYMENT-SIGNATURE` header, as x402 version 2 defines (the backend also reads `X-PAYMENT`, the name in Concordium's guide): `{ "x402Version": 2, "accepted": <the requirements>, "payload": { "txHash": "<hash>" } }`.
   The scheme is named `exact-txhash` because its payload is the hash of a transfer the client already submitted; it is distinct from `@x402/concordium`'s `exact` scheme, whose payload is a signed transaction for the facilitator to submit.
4. The backend reads the transaction from the node and grants the setup only when it is finalized, succeeded, is a transfer of exactly the fee to the executor, was sent by the estate's owner, and has not paid for anything before. The answer carries a base64 `PAYMENT-RESPONSE` settlement.
