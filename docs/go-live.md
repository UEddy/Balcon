# Going live: Balcon on Concordium mainnet

Balcon runs on Concordium testnet today. This is the plan to take it to mainnet and to its first real families, in order, with what each phase needs and how we know it is done.

## Who it is for first

Anyone with a family who owns something worth passing on and wants to name who receives it if something happens to them: savings in a bank, gold or property held by a relative, crypto on a phone. When the one person who knew where everything was dies, the family often finds out too late, or never. Balcon's first users are owners who already hold a little crypto, and the first channel is the people they already trust with paperwork: notaries and community associations that help with wills and documents.

## Phases

Dates are targets. Each phase starts when the one before it is done, not on a date, so a slip moves everything after it.

| Phase | Starts when | Target | Work | Done when |
| --- | --- | --- | --- | --- |
| 0. Testnet | | Now (Dec 2026) | Contract, executor, sponsor, x402 fees, Concordium ID claims, Agent Registry entry with the Verified badge, executor recovery. Recorded runs in `docs/testnet-run.md`. | Every step of a claim, and a backup's takeover, recorded on testnet with explorer links. |
| 1. Harden | Phase 0 done and a reviewer engaged | Jan to Feb 2027 | An external security review of the contract and the executor. Key custody (below). Two servers in two regions instead of one droplet, with the nightly encrypted backup in a separate provider. | The review's findings fixed and published; a restore rehearsed from backup; no single server can open a note or attest alone. |
| 2. Mainnet beta | Phase 1 done; the reviewed module's verifiable build matches | Mar 2027 | Deploy the reviewed module to mainnet with a verifiable build. Register the executor in the mainnet Agent Registry (`<10082,0>`) with its Agent Card and badge. Real identities proved from the Concordium Wallet (or the Concordium ID app, once it can name a payout account). Fees charged in a protocol-level stablecoin to the executor account. | One family's full run on mainnet, from setup to a released valuable, with a real (consenting) heir. |
| 3. Pilot | Phase 2 done and one notary practice or community association signed up | Apr to Jun 2027 | 50 families through that partner. Reminders to owners and the first message to heirs over the channels they already use (email, SMS, WhatsApp, Telegram), with a cap on how often. | 50 owners checking in; every heir reachable; no missed check-in left without a reminder. |
| 4. Professional executors | The pilot's partner running its own backend as backup for its families | H2 2027 | Notaries and lawyers run their own executor on the same contract and pay Balcon a licence fee. Each executor has its own Agent Registry entry, so families can see who acts for them. | A second executor, registered and verified, serving its own clients. |

## Key custody (phase 1)

Today one droplet holds the executor key, the key that opens sealed notes, and the salts behind heir commitments. That is the main reason Balcon is testnet only. The contract already limits what a stolen executor key can do: it cannot move valuables to itself, every attestation waits out the waiting period, and the owner's check-in cancels every claim. Phase 1 makes sure no single machine or person can do even that much alone.

| Secret | Today | Phase 1 | Who must agree to use it | Built on testnet |
| --- | --- | --- | --- | --- |
| Executor signing key (attests, releases, opens claims) | In the backend's env file on the droplet | In a hardware-backed key store that signs Ed25519; the backend asks it to sign each transaction and never sees the key | The key store, and only for the contract's own entrypoints | Every executor call already goes through one signer and a daily fee cap (`node.ts`) |
| Notes key (opens the sealed note an heir receives) | One P-256 key on the droplet | Each note sealed twice, inside to Balcon's key and outside to the custodian's key, with the same sealing format; the custodian removes its layer only for a note whose valuable the contract shows released | Balcon and the custodian | Single-layer sealing (`notes.ts`, `apps/web/src/notes/seal.ts`) |
| Heir salts (needed to check an heir's proof) | On the droplet, in the database | Encrypted under a key held apart from the notes key, with a sealed copy at the owner's backup executor | Balcon, or the backup once it has taken over | Escrow sealed to the backup's own key after it proves it is the backup named on-chain (`escrow.ts`, `saltEscrow.js`); run 6 shows a backup agent taking over by itself |
| Backups | Nightly, encrypted | Off the servers, at a separate provider, with the backup key in a third place | Two people to restore | Nightly encrypted backup |

The custodian in the pilot is the partner notary, who is also every owner's default backup executor; in phase 4 each professional executor holds its own keys the same way.

**The stack phase 1 uses.** These are the choices, not options still to pick:

- **Executor key: AWS KMS, key spec `ECC_NIST_EDWARDS25519`, signing algorithm `ED25519_SHA_512` with `MessageType: RAW`.** AWS KMS has signed Ed25519 since November 2025 ([announcement](https://aws.amazon.com/about-aws/whats-new/2025/11/aws-kms-edwards-curve-digital-signature-algorithm), [key spec reference](https://docs.aws.amazon.com/kms/latest/developerguide/symm-asymm-choose-key-spec.html)). Concordium's SDK signs a transaction by computing its 32-byte sign digest and signing those bytes with plain Ed25519 (`signHelpers.js` in `@concordium/web-sdk`), so the backend's signer becomes one that sends the digest to KMS `Sign` and returns the signature. The key never leaves KMS. The IAM policy lets only the backend's role call `Sign`, and only on that key. The daily fee cap and the queue in `node.ts` stay in front of it. Google Cloud KMS `EC_SIGN_ED25519` ([algorithms](https://docs.cloud.google.com/kms/docs/algorithms)) is the second region's fallback, holding a second executor key named as the backup executor, not a copy of the first.
- **Notes: sealed twice, with the custodian's release rule in code.** The browser seals each note to Balcon's P-256 key as today, then seals that result to the custodian's P-256 key with the same format (`apps/web/src/notes/seal.ts`). The custodian runs a small service that holds its key, reads the contract from its own Concordium node, and removes its layer only for a valuable that the contract shows released to an attested heir. Balcon then removes the inner layer and serves the note to that heir's access token. Neither side can read a note alone, and the custodian needs no trust in Balcon's database: the contract is the record it checks.
- **Heir salts:** encrypted at rest under a KMS data key from a separate key from the executor's (AWS KMS envelope encryption). The escrowed copy for the backup executor is already built (`escrow.ts`, `saltEscrow.js`).

## Effort and slip

Phase 1 is work Balcon controls plus one wait it does not: the reviewer's queue. The estimate below is for one full-time engineer, with the reviewer booked as soon as phase 0 closes.

| Phase | Engineering | Waiting on others | Target | If it slips |
| --- | --- | --- | --- | --- |
| 1. Harden | About 6 weeks: KMS signer and its tests (1), double-sealed notes and the custodian service (2), second region and a rehearsed restore (1), fixes from the review (2) | The security review: typically 2 to 6 weeks of queue, then 2 to 3 weeks of review | Jan to Feb 2027 | Review queue at its long end: phase 1 ends in late March, mainnet beta moves to April |
| 2. Mainnet beta | About 2 weeks: mainnet deploy, registry entry, stablecoin fees, the first family's run | Stablecoin held in contracts and the payout account from the ID app are Concordium's (below); the beta runs without them, with CCD and the Concordium Wallet | Mar 2027 | One month after phase 1 ends |
| 3. Pilot | About 4 weeks over the quarter: reminders over the partner's channels, support, fixes | Signing the partner | Apr to Jun 2027 | Without a partner by April, the pilot starts with families recruited directly and the partner joins in phase 4 |
| 4. Professional executors | About 6 weeks: packaging the backend for an executor to run, licence billing | A second practice willing to run its own executor | H2 2027 | Moves with the pilot |

Each phase's end condition stays as in the table above. A slip moves the dates after it but never the conditions.

## Money

- **Fees:** testnet charges 1,000 CCD once and 500 CCD a year, paid over x402. On mainnet the same two fees are charged in a protocol-level stablecoin, a plain account-to-account transfer that x402 already handles. Protocol-level tokens have been on mainnet since protocol 9 ([Concordium proposals: Protocol Update 9](https://proposals.concordium.com/updates/P9.html)).
- **Costs the fees cover:** the executor pays every on-chain fee for claims, attestations, releases and records, and sponsors the owner's edits and check-ins, all within a daily cap.
- **What one owner costs a year:** measured from the recorded testnet runs (`docs/testnet-run.md`, each fee read back from wallet-proxy's `submissionStatus`). Concordium prices energy in euros, and testnet and mainnet use the same rates today (`euroPerEnergy` 1/50,000 and about 530 CCD per euro on both, read from each network's wallet-proxy `/v0/chainParameters` on 9 Dec 2026), so the CCD figures carry over to mainnet:

  | Transaction | Measured fee | Per owner per year | CCD a year |
  |---|---|---|---|
  | Check-in (`checkIn` or `heartbeatCheckIn`, sponsored) | 11.0 to 11.2 CCD | 12 | about 135 |
  | Edit valuables (`editItems`, sponsored or paid by the owner) | 10.7 to 11.6 CCD | 3 | about 33 |
  | Agent log anchor (`register_data`, at most every six hours when the log changed, for all owners) | 5.0 to 5.5 CCD | up to 1,460 shared | up to about 8,000 in all, a few tens of CCD per owner at a few hundred owners |
  | Per heir who claims: proof request and audit record anchors, attestation, release | 5.0 to 5.5, twice, + 11.8 to 13.0 + 13.9 to 15.3 CCD | once, at the end | 36 to 40 per heir |
  | Opening claims (`openChallenge`, by the agent) | 7.6 to 8.9 CCD | once, at the end | about 8 |
  | A backup executor taking over (`takeOver`) | 8.5 CCD | only if the executor stops | about 8 |
  | Executor's sign of life (`executorPing`, only where a backup is named) | 8.0 CCD | once a waiting period while claims stay open | about 8 per waiting period until the heirs claim or the owner checks in |

  Fees read back on 8 and 9 Dec differ by up to a tenth between runs, because the CCD price of energy follows the CCD to euro rate; the higher figures are used. An owner who checks in monthly costs about 170 CCD a year (about 0.32 euro), and in the year claims open about 8 CCD to open them plus up to 40 CCD per heir who claims. Server, backups and model calls are shared across all owners: testnet runs on one droplet at about 4 US dollars a month, and the model on a free tier. Phase 1 moves to two servers in two regions plus a separate backup provider, by our estimate a few tens of dollars a month in all at pilot size. The yearly fee (500 CCD on testnet, a stablecoin amount on mainnet) leaves a wide margin over chain fees; what it really has to cover is the audit, custody and support, so the mainnet fee is set in phase 2 from the audit quote and the pilot's support hours, not from chain fees.
- **Legal standing:** Balcon is not a will and does not replace one. It hands over what the owner put in it to the person they named, and records each step on-chain. In the pilot, the partner notary checks that what an owner sets up in Balcon agrees with their will, and the go-live review asks a lawyer in each pilot country how a Balcon handover sits next to probate and inheritance tax. Until then Balcon tells owners to keep their will current and to mention Balcon in it: the dashboard's "Balcon and your will" panel gives a sentence to add, saying the will prevails where the two differ, and the landing page's questions say the same.
- **Valuables in the contract:** CCD only. Smart contracts cannot hold protocol-level tokens today, so stablecoin valuables wait until they can. Valuables held elsewhere (bank savings, gold, property, crypto on other chains) never pass through Balcon: the heir receives the owner's note and a plan to collect them, which needs no on-chain funding at all.

## Heirs without a Concordium ID

An heir needs a Concordium ID only on the day they claim, not when the owner names them. On that day they:

1. Install the Concordium Wallet.
2. Verify with an approved identity provider, which checks their identity document.
3. Open an account from that identity.
4. Approve one proof request from Balcon's claim page; what they receive is paid into that account.

The Concordium ID app proves an identity but names no account to pay, so it cannot be the payout path on its own (`docs/concordium-wallet.md`). This is the real cost of Balcon to an heir, and the plan to lower it:

- **They are told early.** The owner can let an heir know they are named, before anything happens (the "Let them know" step), so the first contact is not on a hard day.
- **The heir page walks them through it.** A short first-time guide on the claim page (install the Concordium Wallet, create an identity, create an account, then the ready check), each step linked to Concordium's own guide.
- **They can check now.** The owner's link opens a ready check: the heir installs the wallet, gets their ID and proves it once while the owner is alive, and Balcon tells them their ID matches and which account would be paid. Nothing is attested or paid. The hard part is done on an ordinary day, and an heir whose ID does not match finds out while the owner can still fix the record.
- **Someone helps.** In the pilot the partner notary or association walks heirs through the steps in person.
- **No deadline to claim.** The contract has no time limit for an heir: an unclaimed valuable stays in the contract, never with Balcon, until its heir proves who they are.
- **There is a way out.** If an heir never gets an ID, or declines, the owner's backup heir or charity for that valuable receives it instead, and the decline is recorded on-chain.
- **One app later.** When the Concordium ID app can name a payout account, heirs will need only that app.

## Valuables outside the contract

Most of what a family loses is not on-chain: a bank account in another country, gold kept by a relative, a property deed, a crypto wallet on another chain. Balcon does not hold these and does not pretend to. For each one it hands the right heir, and only that heir, what they need to collect it: the owner's sealed note (where it is, which bank or person, what to bring), the plan the agent drafts from it, and the letters the agent drafts for the bank or registry. The heir still goes through that bank's or country's own process. What Balcon adds is that the information reaches the person the owner named, only after the owner stops checking in, with every step on record. The contract holds CCD, and stablecoins once contracts can hold them.

## Smarter check-ins (after the pilot)

Today the owner checks in on a fixed interval, and the first step is already running on testnet: for owners on Telegram, the agent decides each period when to send its one judged reminder, from whether the owner's own account has signed on-chain since checking in and how late they checked in before, and logs each decision (README, "The executor agent"). The aim is an interval as long as a year, with the agent deciding when to ask in between from more signals.

- **The agent decides when to ask, never whether someone is alive.** Signals only delay or bring forward a reminder. The agent never checks in for the owner and never opens claims because of a signal; the owner's own check-in and the contract's deadline stay the only rule, so a hacked or automated account that keeps posting cannot lock heirs out.
- **Owners on social media** connect the accounts they choose, once, by consent. The agent reads only whether there was activity and when, never content. Recent activity means no reminder is needed yet; a long silence means it asks sooner, then escalates: Telegram, then a trusted contact, then the deadline.
- **Owners without social media** get signals from what they already do: any transaction signed by their own Concordium account (read from the chain, with no new permission), a reply to a monthly message on the channel they use, or a trusted contact who confirms they saw them.
- **Accountable:** each decision to ask or to wait is logged in the agent's hash-chained action log, whose head is anchored on-chain with `register_data` at most every six hours, so the agent's judgement can be checked afterwards.
- **Limits we state:** platforms restrict reading activity (X and Meta in particular), scheduled posts look like activity, and the owner can revoke any connection at any time.

## What we need from Concordium

| Need | Blocks the mainnet beta? |
| --- | --- |
| Smart contracts that can hold protocol-level stablecoins, for stablecoin valuables | No. The beta holds CCD, as on testnet, and stablecoin valuables follow when contracts can hold them. |
| The Concordium ID app able to answer with an account credential, or to name a payout account, so heirs need only one app (see `docs/concordium-wallet.md`) | No. Heirs use the Concordium Wallet, as in run 11. |
| A mainnet grant for the security review and the first year of servers | It sets when the review starts, so it moves phase 1's end, not what phase 1 is. |

## What ships before the review

The review should look at the system that goes live, so phase 1 builds first and the reviewer gets the result:

- **Before the review:** the KMS signer for the executor key, double-sealed notes and the custodian's service, encrypted salts, the second region and a rehearsed restore. None of these change the contract.
- **Reviewed:** the contract module that will be deployed to mainnet (its verifiable build), the executor's claim path (`claims.ts`, `node.ts`), the custodian's release rule, and the key custody above.
- **After the review:** only the fixes it asks for, then the mainnet deploy of the reviewed module, whose verifiable build must match the reviewed source.

## Threats, today and after phase 1

What an attacker can do on testnet today, and what is left of it once phase 1 ships. The contract's limits hold in both columns: only claims opened after a missed deadline can be attested, every attestation waits out the waiting period before release, and the owner's check-in cancels every open claim.

| Attacker has | What they can do today | After phase 1 |
| --- | --- | --- |
| The executor key file | Once claims are open, attest an account they control (any account but the owner's or the executor's) for a valuable, and release it after the waiting period unless the owner checks in or the executor revokes it. Open claims on an estate whose deadline has passed. | There is no key file to steal. The key stays in KMS, which signs only for the backend's role, and the backend signs an attestation only after a proof check. They would need control of the running backend, the next row. |
| Root on the droplet | Everything in the row above, plus: read every sealed note, read the heir salts, and from those test guesses of an heir's document number against the commitments. Send Telegram messages as Balcon. | Ask KMS to sign while they hold the backend, which leaves a CloudTrail record and still waits out the waiting period. Notes stay closed: the custodian removes its layer only for valuables the contract shows released. Salts are encrypted under a key the backend role can use but not export. |
| Control of the model's output | Bounded by the schema in code: time the one reminder in a period, or delay its own `openChallenge` by at most a quarter of the interval and never more than three days. It cannot attest, release, check in or name anyone. Every decision it makes is published with its inputs. | The same. The model never gets more authority than this. |
| The owner's device key (one-tap check-in) | Check in for the owner, which keeps claims from opening. It cannot move or change any valuable. | The same, and the owner can replace it (`setHeartbeatKey`). |
| An heir's phone, without their identity | Nothing: a claim needs a proof from the heir's own Concordium identity that matches the commitment, and the payout goes to the account that made the proof. | The same. |

## Risks we are watching

- **Trust in the executor:** the contract trusts the executor's off-chain proof check. Mitigations: the owner's check-in always wins, the waiting period, every attestation and decline recorded on-chain, and in phase 4 a choice of executor.
- **The executor disappears:** the contract lets the owner replace the executor while checking in (`setExecutors`) and name a backup executor, who may take over (`takeOver`) once the executor has shown no sign of life for four waiting periods while claims are open. Balcon pings each such estate once a waiting period (`executorPing`), so heirs who are slow to come forward never hand control to the backup. In the pilot the partner notary is every owner's default backup and runs Balcon's open-source backend with their own account. Balcon seals each estate's salts to that backend (`saltEscrow.js`, built and tested), without which a new executor cannot check a proof; the pilot makes this automatic when the owner names the backup, instead of an operator step.
- **Heirs who never get an ID:** the owner can name a backup heir or a charity for each valuable, and a decline follows that choice.
- **An heir's document is renewed:** a passport number changes on renewal, so a commitment to it would stop matching. The owner can commit to the national ID number instead where the heir has one (it usually stays the same for life), and from the pilot the agent asks the owner once a year to confirm each heir's document is still current, using the contract's `updateItem`, which already lets the owner change an heir.
- **Owners who forget to check in:** reminders over their own channels before the deadline, one-tap check-ins, and a waiting period long enough to come back.
