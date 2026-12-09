# Concordium Wallet as an heir path: investigation

Status: the heir path. The phone test on a diagnostic page passed (the proof verified with "Credential: account"), and the heir page offers **Prove with Concordium Wallet** for claims, declines and "Check with my ID".

## Why not the ID app

A claim pays out to the account behind the proof, so Balcon's request asks for account claims (`addAccountClaims` in `services/backend/src/node.ts`). Tested on testnet: the Concordium ID app answers with an identity credential, never an account credential, and the SDK's check refuses it with `Request statement does not include "identity" source`. The heir page keeps the ID app button; if it is used, the page explains that the ID app proves the identity but names no account to receive into, and points to the Concordium Wallet. Refusals are logged with their reason (`services/backend/src/proofRefusal.ts`).

## What we saw first

Connecting the Concordium Wallet on a phone showed "dApp connection failed". That was before the plain `wc:` pairing link below.

## What the wallet's source says

Source read: https://github.com/Concordium/cryptox-android at commit `c2b006c35ff5a0360bffe54d3d4cfbdb89bef351` (3 Dec 2026), the Android app published as Concordium Wallet. Paths below are under `app/src/main/java/com/concordium/wallet/ui/walletconnect/`.

1. **The message comes from a failed pairing, before any proposal.** "dApp connection failed. Please, refresh the page and try again" is the string `wallet_connect_error_connection_failed`, shown for `Error.ConnectionFailed`. That error is raised in one place: the error callback of `CoreClient.Pairing.pair` in `WalletConnectViewModel.pair` (line 312, log tag `failed_pairing`). So the wallet never reached our session proposal: neither our networks nor our methods were judged.
2. **Which links it can pair with.** The manifest registers the `wc` and `cryptox-wc` schemes. `handleUri` (line 244) reads a `uri` query parameter when there is one, but for a pairing it calls `pair(originalUri)` (line 295), the link exactly as received. A plain `wc:` link pairs. A wrapped link such as `cryptox-wc://wc?uri=...` is handed whole to the pairing call, which expects a `wc:` link. The deep links in `@concordium/wallet-connectors` 0.10.0 for this wallet on testnet are `concordiumwallettest://` and `cryptoxtestnet://`, which this manifest does not register.
3. **Other reasons a pairing fails** in WalletConnect: the link was already used (a second scan of the same QR code), or it expired. Both end in the same message.
4. **What it accepts once paired** (`onSessionProposal`, line 364): one namespace whose chains are all in `ccd:<first 32 characters of the genesis hash>` or `ccd:testnet` (line 78); methods only from `sign_and_send_transaction`, `sign_message`, `request_verifiable_presentation`, `request_verifiable_presentation_v1`, `sign_and_send_sponsored_transaction` (line 92); at least one account. Otherwise it rejects the session with a reason, which our log now shows.
5. **Identity proofs.** `WalletConnectVerifiablePresentationV1RequestHandler` takes the same V1 request as the ID app. It needs a wallet created from a seed phrase (line 104), accepts only identity claims (the SDK type that covers both identity and account credentials), and proves account claims from an account whose identity can prove them (line 161). Balcon's request is account claims revealing one attribute, with every testnet identity provider as issuer (`services/backend/src/node.ts`, `anchorRequest`). So the wallet should be able to answer it.

## What was built (no new dependency, no contract change)

On a diagnostic page used for the investigation (since removed from the site, as the heir page now does the same), a "Concordium Wallet (test)" button:

- proposes the ID app's namespace (chain `ccd:4221332d34e1694168c2a0c0b3fd0f27`, the methods listed in point 4, which the source accepts);
- shows our own QR code and tap link of the **plain** `wc:` link;
- logs the proposal and the answer: approval (chains, number of accounts, methods), rejection (code and reason), or cancellation with no answer, which means the pairing failed in the wallet. The log never holds the pairing link, a topic, a key or an account;
- once connected, "Request proof" sends the same V1 request as for the ID app.

## Test result

On a phone, the Concordium Wallet set to testnet (created from a seed phrase, with an account under a testnet identity) paired with that page from the plain `wc:` QR code and answered "Request proof": the backend's full SDK check passed and reported "Credential: account", with the account behind it. The same request answered by the Concordium ID app returns an identity credential, which the check refuses for an account request. So the heir page offers **Prove with Concordium Wallet** only, with one line saying why not the ID app. The diagnostic page was taken off the site on 9 Dec once the Wallet path was proven, and its code was removed; git history keeps it.

Not yet recorded: a claim made through the Concordium Wallet on the heir page itself. The claims in run 2 of `docs/testnet-run.md` were proved by a test script that builds the same verifiable presentation from the heir's account credential, not by the wallet app. The first heir-page claim with the wallet will be added there with its proof request, audit record and attestation hashes.
