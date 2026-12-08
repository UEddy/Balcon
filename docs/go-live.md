# Going live: Balcon on Concordium mainnet

Balcon runs on Concordium testnet today. This is the plan to take it to mainnet and to its first real families, in order, with what each phase needs and how we know it is done.

## Who it is for first

Diaspora households with valuables in more than one country: savings in a home-country bank, gold or property held by family, crypto on a phone. When the one person who knew where everything was dies, the family often finds out too late, or never. Balcon's first users are the owners in those households who already hold a little crypto, and the first channel is the people they already trust with paperwork: notaries and community associations that help with wills and documents.

## Phases

| Phase | When | Work | Done when |
| --- | --- | --- | --- |
| 0. Testnet | Now (Dec 2026) | Contract, executor, sponsor, x402 fees, Concordium ID claims, Agent Registry entry with the Verified badge. Recorded run in `docs/testnet-run.md`. | Every step of a claim recorded on testnet with explorer links. |
| 1. Harden | Jan to Feb 2027 | An external security review of the contract and the executor. Key custody (below). Two servers in two regions instead of one droplet, with the nightly encrypted backup in a separate provider. | The review's findings fixed and published; a restore rehearsed from backup. |
| 2. Mainnet beta | Mar 2027 | Deploy the reviewed module to mainnet with a verifiable build. Register the executor in the mainnet Agent Registry (`<10082,0>`) with its Agent Card and badge. Real identities through the Concordium ID app. Fees charged in a protocol-level stablecoin to the executor account. | One family's full run on mainnet, from setup to a released valuable, with a real (consenting) heir. |
| 3. Pilot | Apr to Jun 2027 | 50 families through one notary practice or community association. Reminders to owners and the first message to heirs over the channels they already use (email, SMS, WhatsApp, Telegram), with a cap on how often. | 50 owners checking in; every heir reachable; no missed check-in left without a reminder. |
| 4. Professional executors | H2 2027 | Notaries and lawyers run their own executor on the same contract and pay Balcon a licence fee. Each executor has its own Agent Registry entry, so families can see who acts for them. | A second executor, registered and verified, serving its own clients. |

## Key custody (phase 1)

Today one droplet holds the executor key, the key that opens sealed notes, and the salts behind heir commitments. That is the main reason Balcon is testnet only.

- **Notes key:** split between Balcon and an independent custodian (the notary in the pilot), so neither can open a note alone; a note opens only against its on-chain release event.
- **Salts:** encrypted under a key held apart from the notes key, so a leak of one store reveals nothing on its own.
- **Executor key:** in a hardware-backed key store; the server asks it to sign, never holds it.
- **Backups:** off the servers, encrypted, with the backup key in a third place.

## Money

- **Fees:** testnet charges 1,000 CCD once and 500 CCD a year, paid over x402. On mainnet the same two fees are charged in a protocol-level stablecoin, a plain account-to-account transfer that x402 already handles. Protocol-level tokens have been on mainnet since protocol 9 ([Concordium proposals: Protocol Update 9](https://proposals.concordium.com/updates/P9.html)).
- **Costs the fees cover:** the executor pays every on-chain fee for claims, attestations, releases and records, and sponsors the owner's edits and check-ins, all within a daily cap.
- **Valuables in the contract:** CCD only. Smart contracts cannot hold protocol-level tokens today, so stablecoin valuables wait until they can. Valuables held elsewhere (bank savings, gold, property, crypto on other chains) never pass through Balcon: the heir receives the owner's note and a plan to collect them, which needs no on-chain funding at all.

## Heirs without a Concordium ID

An heir needs a Concordium ID only on the day they claim. They install the Concordium ID app, verify with an approved identity provider, and approve one proof. Balcon's message to the heir and the claim page walk them through it; the notary in the pilot can help in person.

## What we need from Concordium

- Smart contracts that can hold protocol-level stablecoins, for stablecoin valuables.
- The Concordium Wallet as an heir path for verifiable presentations (see `docs/concordium-wallet.md`).
- A mainnet grant for the security review and the first year of servers.

## Risks we are watching

- **Trust in the executor:** the contract trusts the executor's off-chain proof check. Mitigations: the owner's check-in always wins, the waiting period, every attestation and decline recorded on-chain, and in phase 4 a choice of executor.
- **Heirs who never get an ID:** the owner can name a backup heir or a charity for each valuable, and a decline follows that choice.
- **Owners who forget to check in:** reminders over their own channels before the deadline, one-tap check-ins, and a waiting period long enough to come back.
