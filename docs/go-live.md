# Going live: Balcon on Concordium mainnet

Balcon runs on Concordium testnet today. This is the plan to take it to mainnet and to its first real families, in order, with what each phase needs and how we know it is done.

## Who it is for first

Diaspora households with valuables in more than one country: savings in a home-country bank, gold or property held by family, crypto on a phone. When the one person who knew where everything was dies, the family often finds out too late, or never. Balcon's first users are the owners in those households who already hold a little crypto, and the first channel is the people they already trust with paperwork: notaries and community associations that help with wills and documents.

## Phases

| Phase | When | Work | Done when |
| --- | --- | --- | --- |
| 0. Testnet | Now (Dec 2026) | Contract, executor, sponsor, x402 fees, Concordium ID claims, Agent Registry entry with the Verified badge. Recorded run in `docs/testnet-run.md`. | Every step of a claim recorded on testnet with explorer links. |
| 1. Harden | Jan to Feb 2027 | An external security review of the contract and the executor. Key custody (below). Two servers in two regions instead of one droplet, with the nightly encrypted backup in a separate provider. | The review's findings fixed and published; a restore rehearsed from backup. |
| 2. Mainnet beta | Mar 2027 | Deploy the reviewed module to mainnet with a verifiable build. Register the executor in the mainnet Agent Registry (`<10082,0>`) with its Agent Card and badge. Real identities proved from the Concordium Wallet (or the Concordium ID app, once it can name a payout account). Fees charged in a protocol-level stablecoin to the executor account. | One family's full run on mainnet, from setup to a released valuable, with a real (consenting) heir. |
| 3. Pilot | Apr to Jun 2027 | 50 families through one notary practice or community association. Reminders to owners and the first message to heirs over the channels they already use (email, SMS, WhatsApp, Telegram), with a cap on how often. | 50 owners checking in; every heir reachable; no missed check-in left without a reminder. |
| 4. Professional executors | H2 2027 | Notaries and lawyers run their own executor on the same contract and pay Balcon a licence fee. Each executor has its own Agent Registry entry, so families can see who acts for them. | A second executor, registered and verified, serving its own clients. |

## Key custody (phase 1)

Today one droplet holds the executor key, the key that opens sealed notes, and the salts behind heir commitments. That is the main reason Balcon is testnet only.

- **Notes key:** split between Balcon and an independent custodian (the notary in the pilot), so neither can open a note alone; a note opens only against its on-chain release event.
- **Salts:** encrypted under a key held apart from the notes key, so a leak of one store reveals nothing on its own, with an escrowed copy at the backup executor, so a backup that takes over (see Risks) can still check heirs' proofs.
- **Executor key:** in a hardware-backed key store; the server asks it to sign, never holds it.
- **Backups:** off the servers, encrypted, with the backup key in a third place.

## Money

- **Fees:** testnet charges 1,000 CCD once and 500 CCD a year, paid over x402. On mainnet the same two fees are charged in a protocol-level stablecoin, a plain account-to-account transfer that x402 already handles. Protocol-level tokens have been on mainnet since protocol 9 ([Concordium proposals: Protocol Update 9](https://proposals.concordium.com/updates/P9.html)).
- **Costs the fees cover:** the executor pays every on-chain fee for claims, attestations, releases and records, and sponsors the owner's edits and check-ins, all within a daily cap.
- **What one owner costs a year:** measured from the recorded testnet runs (`docs/testnet-run.md`, each fee read back from wallet-proxy's `submissionStatus`). Concordium prices energy in euros, and testnet and mainnet use the same rates today (`euroPerEnergy` 1/50,000 and about 530 CCD per euro on both, read from each network's wallet-proxy `/v0/chainParameters` on 9 Dec 2026), so the CCD figures carry over to mainnet:

  | Transaction | Measured fee | Per owner per year | CCD a year |
  |---|---|---|---|
  | Check-in (`checkIn` or `heartbeatCheckIn`, sponsored) | 11.0 to 11.2 CCD | 12 | about 135 |
  | Edit valuables (`editItems`, sponsored) | 11.4 to 11.6 CCD | 3 | about 35 |
  | Agent log anchor (`register_data`, one a day for all owners) | 5.5 CCD | 365 shared | about 2,000 in all, a few CCD per owner at a few hundred owners |
  | Per heir who claims: proof request and audit record anchors, attestation, release | 5.5 + 5.5 + 13.0 + 15.3 CCD | once, at the end | about 40 per heir |
  | Opening claims (`openChallenge`, by the agent) | 8.5 to 8.9 CCD | once, at the end | about 9 |

  An owner who checks in monthly costs about 170 CCD a year (about 0.32 euro), and in the year claims open about 9 CCD to open them plus about 40 CCD per heir who claims. Server, backups and model calls are shared across all owners; on testnet the model runs on a free tier. The yearly fee (500 CCD on testnet, a stablecoin amount on mainnet) leaves a wide margin over chain fees; what it really has to cover is the audit, custody and support, so the mainnet fee is set in phase 2 from the audit quote and the pilot's support hours, not from chain fees.
- **Legal standing:** Balcon is not a will and does not replace one. It hands over what the owner put in it to the person they named, and records each step on-chain. In the pilot, the partner notary checks that what an owner sets up in Balcon agrees with their will, and the go-live review asks a lawyer in each pilot country how a Balcon handover sits next to probate and inheritance tax. Until then Balcon tells owners to keep their will current and to mention Balcon in it.
- **Valuables in the contract:** CCD only. Smart contracts cannot hold protocol-level tokens today, so stablecoin valuables wait until they can. Valuables held elsewhere (bank savings, gold, property, crypto on other chains) never pass through Balcon: the heir receives the owner's note and a plan to collect them, which needs no on-chain funding at all.

## Heirs without a Concordium ID

An heir needs a Concordium ID only on the day they claim. They install the Concordium Wallet, verify with an approved identity provider, open an account from that identity, and approve one proof; what they receive is paid into that account. (The Concordium ID app proves an identity but names no account to pay, so it cannot be the payout path on its own; see `docs/concordium-wallet.md`.) Balcon's message to the heir and the claim page walk them through it; the notary in the pilot can help in person.

## Smarter check-ins (after the pilot)

Today the owner checks in on a fixed interval, and the first step is already running on testnet: for owners on Telegram, the agent decides each period when to send its one judged reminder, from whether the owner's own account has signed on-chain since checking in and how late they checked in before, and logs each decision (README, "The executor agent"). The aim is an interval as long as a year, with the agent deciding when to ask in between from more signals.

- **The agent decides when to ask, never whether someone is alive.** Signals only delay or bring forward a reminder. The agent never checks in for the owner and never opens claims because of a signal; the owner's own check-in and the contract's deadline stay the only rule, so a hacked or automated account that keeps posting cannot lock heirs out.
- **Owners on social media** connect the accounts they choose, once, by consent. The agent reads only whether there was activity and when, never content. Recent activity means no reminder is needed yet; a long silence means it asks sooner, then escalates: Telegram, then a trusted contact, then the deadline.
- **Owners without social media** get signals from what they already do: any transaction signed by their own Concordium account (read from the chain, with no new permission), a reply to a monthly message on the channel they use, or a trusted contact who confirms they saw them.
- **Accountable:** each decision to ask or to wait is logged in the agent's hash-chained action log, whose head is anchored on-chain daily with `register_data`, so the agent's judgement can be checked afterwards.
- **Limits we state:** platforms restrict reading activity (X and Meta in particular), scheduled posts look like activity, and the owner can revoke any connection at any time.

## What we need from Concordium

- Smart contracts that can hold protocol-level stablecoins, for stablecoin valuables.
- The Concordium ID app able to answer with an account credential, or to name a payout account, so heirs need only one app (see `docs/concordium-wallet.md`).
- A mainnet grant for the security review and the first year of servers.

## Risks we are watching

- **Trust in the executor:** the contract trusts the executor's off-chain proof check. Mitigations: the owner's check-in always wins, the waiting period, every attestation and decline recorded on-chain, and in phase 4 a choice of executor.
- **The executor disappears:** the contract lets the owner replace the executor while checking in (`setExecutors`) and name a backup executor, who may take over (`takeOver`) once the executor has shown no sign of life for four waiting periods while claims are open. Balcon pings each such estate once a waiting period (`executorPing`), so heirs who are slow to come forward never hand control to the backup. In the pilot the partner notary is every owner's default backup and runs Balcon's open-source backend with their own account. Balcon seals each estate's salts to that backend (`saltEscrow.js`, built and tested), without which a new executor cannot check a proof; the pilot makes this automatic when the owner names the backup, instead of an operator step.
- **Heirs who never get an ID:** the owner can name a backup heir or a charity for each valuable, and a decline follows that choice.
- **An heir's document is renewed:** a passport number changes on renewal, so a commitment to it would stop matching. The owner can commit to the national ID number instead where the heir has one (it usually stays the same for life), and from the pilot the agent asks the owner once a year to confirm each heir's document is still current, using the contract's `updateItem`, which already lets the owner change an heir.
- **Owners who forget to check in:** reminders over their own channels before the deadline, one-tap check-ins, and a waiting period long enough to come back.
