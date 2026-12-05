# Balcon

Balcon is an estate vault on Concordium testnet. This README is a working draft; the full version comes with the end-to-end demo.

## Limits

- Concordium ID proofs travel over WalletConnect. `@walletconnect/sign-client`, pulled in by Concordium's `@concordium/wallet-connectors`, is under the WalletConnect Community License from Reown, Inc. It is royalty-free for development and non-commercial use; Reown may require a paid commercial licence above usage thresholds it sets.
- `@walletconnect/modal` is deprecated by its publisher in favour of Reown AppKit. Balcon does not depend on it directly: it comes in through Concordium's `@concordium/wallet-connectors` 0.10.0.
- An heir's Concordium credential must be valid beyond the current month. The Concordium SDK treats a credential as expired from the start of its expiry month, so a claim made during that month is refused.
