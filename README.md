# Balcon

Balcon keeps a sealed record of your valuables and who receives each one, and watches for your check-ins. If they stop, the one person you named proves who they are with Concordium ID, and Balcon's executor agent hands them what you left: CCD held by the contract, and for everything else, your note, a handover plan and letters ready to send. Concordium testnet only.

Live: https://trybalcon.vercel.app · For judges: https://trybalcon.vercel.app/judges · Demo video: https://youtu.be/Bi6rrxHIaQk

**Checking it in 60 seconds:**

1. Open https://trybalcon.vercel.app/judges and press **Check everything now**. Your browser, not Balcon, checks the agent's record against Concordium testnet. No wallet needed.
2. Read the agent's latest decisions there. Each shows what it saw, what it chose, and what the fixed rule would have chosen.
3. Read run 11 in `docs/testnet-run.md`: an heir claims on a phone with the Concordium Wallet app and receives 10 CCD. Every step is a testnet transaction you can look up.
4. Read `docs/example-held-elsewhere.md`: what that heir receives for a bank account abroad, from run 12.

### What if Balcon itself misbehaves?

Balcon checks the heir's ID and tells the contract who may be paid, so it is fair to ask what stops Balcon from paying the wrong person.

- **The owner can always stop it.** One check-in cancels every open claim. Claims only open after the owner misses a check-in.
- **Nothing is paid at once.** Every claim waits out a waiting period the owner chose before anything moves, and anyone can watch it on-chain.
- **Every check leaves a public trace.** Each proof check is recorded on Concordium, and the claim on the contract names that record, so anyone can see which check a payout rests on.
- **Balcon cannot pay itself or the owner.** The contract refuses both.
- **The AI never decides who is paid.** It only times reminders and can delay opening claims, within a hard cap. Who is paid comes from the ID proof and the contract.
- **Balcon can be replaced.** The owner can name a backup executor, such as a notary, who takes over if Balcon goes quiet (run 6 shows it on testnet).
- **Still trusted today:** Balcon's server holds the key that opens sealed notes. Moving it into separate custody comes before mainnet (`docs/go-live.md`, which also has a threat table).

The rest of this README is the reference: what each part does and the file it lives in.

## The problem

What a family owns often lives in one person's head: which bank, which drawer, which app, which password. When that person dies, the knowledge goes with them.

- In the US, state treasurers returned $4.25 billion of unclaimed property to its owners in fiscal 2025 alone, money people or their families had lost track of ([NAUPA FY 2025 report](https://unclaimed.org/wp-content/uploads/NAUPA-FY-25-Report.pdf)).
- Crypto is harder still: nobody else can open a wallet without its keys. Chainalysis estimated that 2.78 to 3.79 million bitcoin were already lost for good ([Fortune, 2017](https://fortune.com/2017/11/25/lost-bitcoins)).
- In the UK, when someone dies with no will and no known relatives, everything they leave passes to the Crown ([GOV.UK, Bona Vacantia](https://www.gov.uk/unclaimed-estates-bona-vacantia)).

Dead man's switches hand a secret to whoever holds a link, with no proof that they are the person named. Balcon releases each valuable only to the heir who proves who they are with Concordium ID, and only after the owner has stopped checking in and a waiting period has passed.

## How it works

1. **Pay and set up.** The owner pays the setup fee and first year in one CCD transfer over x402, which also links a passkey. One wallet signature sets up the contract instance and this device's one-tap check-in key; Balcon sponsors the fee.
2. **Name who receives each one.** Each valuable gets a kind (CCD kept by the contract, or held elsewhere), an heir identified by a commitment to their ID document number, and a note sealed in the browser. All valuables are saved in one transaction. While checking in, the owner can take the CCD in a valuable back (`withdraw`, sponsored).
3. **Check in.** One tap, signed by an Ed25519 device key that the contract verifies; every few taps the wallet signs instead. The dashboard warns as the deadline nears.
4. **Claims open.** If the owner misses the deadline, Balcon opens claims itself (`openChallenge`), after a short grace it may allow an owner who is clearly still active on-chain; anyone else can too, and the heir's page keeps an Open claims button as a fallback. The heir connects the Concordium Wallet app and approves one proof. The executor checks it against the owner's record, anchors the request and the audit record on-chain, and attests the claim.
   Before any of this, an heir who got the owner's link can press **Check my ID works now**: the same proof, matched against the owner's record while the owner still checks in, which tells them they are ready and which account would be paid. Nothing is attested or paid (`/api/ready`, `completeReady` in `services/backend/src/claims.ts`).

   Heirs see a first-time guide on the heir page: what they need, the three set-up steps with Concordium's own guides, what happens after, and that Balcon never asks for a seed phrase. Owners see "Balcon and your will" on their dashboard: Balcon is not a will, and a sentence to add to theirs says the will prevails where the two differ.

   The key to a handover plan lives in the browser that claimed. An heir who claimed on one phone and opens Balcon on another presses **Open with my ID**: the same proof again, and only the account the contract attested gets a new key for that browser. Nothing changes on-chain beyond the anchored request (`/api/reopen`, `completeReopen`).
   Heirs without a claim number prove their ID the same way and Balcon looks for anything left to them; while the owner still checks in, every answer is the same neutral line, so nobody can learn they were named.
5. **Release.** After the waiting period, unless the owner checks in, the contract releases each valuable to its attested heir. The heir opens the handover plan, paperwork drafts and the heir chat.

### The parts and who holds what

```mermaid
flowchart LR
  Owner["Owner<br/>browser wallet or Concordium Wallet<br/>passkey, one-tap device key"] -- "setup, valuables, check-ins<br/>(sponsored)" --> Contract["balcon_estate contract<br/>(testnet)"]
  Agent["Balcon executor agent<br/>(backend)"] -- "openChallenge, attestClaim,<br/>release, executorPing" --> Contract
  Agent -- "decisions and actions" --> Log["Hash-chained action log<br/>/api/agent/log"]
  Log -- "head anchored with register_data" --> Chain[("Concordium testnet")]
  Heir["Heir<br/>Concordium Wallet app"] -- "one ID proof<br/>(verifiable presentation V1)" --> Agent
  Agent -- "proof request and audit record anchored" --> Chain
  Contract -- "CCD released to the account behind the proof" --> Heir
  Agent -- "Agent Card, badge" --> Registry["Agent Registry"]
  Other["Another registered agent"] -- "x402 fee in CCD" --> Agent
```

The model behind the agent's decisions sees only numbers and booleans and can only time a reminder or delay the agent's own `openChallenge` within a cap set in code. Who gets paid is decided by the contract and a deterministic proof check, never by the model.

## Check it on testnet

| What | Where |
| --- | --- |
| The runs' valuables contracts | Run 1, setup and check-ins: [`<13283,0>`](https://testnet.ccdscan.io/?dcount=1&dentity=contract&dcontractAddressIndex=13283&dcontractAddressSubIndex=0). Run 2, an heir's claim, the owner cancelling it, a wrong heir refused, release and handover plan: [`<13329,0>`](https://testnet.ccdscan.io/?dcount=1&dentity=contract&dcontractAddressIndex=13329&dcontractAddressSubIndex=0). Run 3, a backup executor takes over: `<13345,0>`. Run 5, open or grace: `<13346,0>`. Run 6, Balcon's agent takes over as backup and releases: `<13347,0>`. Runs 7 and 8, a longer grace, then a decline and the backup heir released: `<13348,0>`. Run 9, the liveness watch on Telegram: `<13349,0>`. Run 10, the model gives a habitually late owner grace the rule would not: `<13350,0>`. Runs 11 and 12, an heir claims from the Concordium Wallet app on a phone, receives 10 CCD, then the valuable held elsewhere: `<13334,0>`. Run 4 is a paid call from another agent. |
| Every transaction of the run, read back from the explorer | [docs/testnet-run.md](docs/testnet-run.md) |
| The executor in the Agent Registry | Agent 1978 in `<12802,0>`, badge `JyP9XQ1VyQ8dYhJ51Hg2x`: [badge check](https://agent-registry-mcp.concordium.com/v1/check-badge/JyP9XQ1VyQ8dYhJ51Hg2x) |
| Its Agent Card and the hash the registry holds | [agent-card.json](https://trybalcon.vercel.app/.well-known/agent-card.json), SHA-256 in `apps/web/agent-card.sha256` |
| The contract module, verifiable | [Verify the contract](#verify-the-contract) |
| The agent's action log, rebuilt and checked against its on-chain anchors | `GET /api/agent/log` and `/api/agent/log/anchors`; run `node dist/verifyAgentLog.js` in `services/backend` after `npm run build` (reads only) |
| Who signed a transaction and who sponsored its fee | `GET /api/tx/{hash}` returns `sender` and `sponsor` |
| The plan for going live | [docs/go-live.md](docs/go-live.md) |

## Concordium components

| Component | Where |
| --- | --- |
| Smart contract (Rust, concordium-std), verifiable build | `contracts/balcon_estate`: check-ins, claims, waiting period, release, and executor recovery: the owner names a backup executor (`setExecutors`), who may take over (`takeOver`) if, while claims are open, the executor shows no sign of life for four waiting periods. Balcon's agent sends `executorPing` once a waiting period on every estate with open claims that names a backup (with none named, a ping would protect nothing), so a slow heir never hands control to the backup. The backup runs this same backend with their own account: `saltEscrow.js` seals the estate's heir salts to their backend's notes key, only after that backend signs a fresh nonce and its notes key with the account key of the backup named on-chain (`GET /api/escrow/key-proof`), and their agent calls `takeOver` once Balcon has gone quiet, then checks heirs' proofs as Balcon would (`services/backend/src/escrow.ts`, `takeOverWhenQuiet` in `autoOpen.ts`) |
| Concordium ID, verifiable presentations V1 | The heir proves the ID document number the owner recorded from the Concordium Wallet, over WalletConnect. The ID app's identity-only answer names no account to pay, so it is refused with a clear message (`apps/web/src/heir`, `services/backend/src/node.ts`, `services/backend/src/proofRefusal.ts`) |
| Verification audit records | Each proof request and each checked proof is anchored before a claim is accepted |
| Sponsored transactions | Setup, saving the valuables, one-tap check-ins (`services/backend/src/sponsor.ts`) |
| Ed25519 signature checks in the contract | One-tap check-ins |
| `register_data` | Handover plan log entries, and, at most every six hours when it changed, the latest hash of the agent's action log (`services/backend/src/logAnchor.ts`), paid within the sponsor's daily cap |
| x402 payments in CCD with a memo | Setup and yearly fee (`services/backend/src/x402.ts`) |
| Browser Wallet and `@concordium/wallet-connectors` | Owner signing; heir connection to the Concordium Wallet app |
| Agent Registry (CIS-8004), Agent Card and the Verified by Concordium badge | Agent 1978 in `<12802,0>`; its card at `apps/web/public/.well-known/agent-card.json` lists its duties, and its hash is anchored on-chain with `setAgentURI`; the badge check passes; registration in `docs/agent-registration.md` |

## The executor agent

The agent never decides who is paid: the contract and a deterministic proof check do. Around that it works like a human executor.

- **Liveness watch, a decision each period:** for owners who linked Telegram, the agent decides when to send its one judged reminder, between a quarter of the period and the point where a fifth is left. It reads the owner's next account nonce over gRPC to see whether they have signed anything on-chain since checking in, and remembers how late they checked in before; the model (same Groq model) gets those numbers and booleans only, never an account or a date, and answers remind or wait with a one-line reason. Without a key, or if the model fails or answers out of shape, a fixed rule decides (remind past half the period unless the owner has been active on-chain). It cannot check in for the owner, open claims or touch the chain: its only effect is one message. The fixed reminders at a fifth left, at the deadline and when claims open are sent whatever it decides. Every decision, remind or wait, goes into the hash-chained action log with the SHA-256 of its inputs and reason, and the log's head is anchored on-chain at most every six hours when it changed. Tests: `services/backend/test/livenessAgent.test.ts`. The dashboard also warns as the deadline nears.
- **Handover plan, paperwork drafts and heir chat:** for a released valuable only, for the heir it was released to. The model (`openai/gpt-oss-120b` on Groq, Zero Data Retention on) gets the kind of valuable and, for the chat, the heir's question after redaction; it never sees notes, names, document numbers, salts, commitments or addresses. Placeholders are filled on the droplet. Without a key, fixed templates answer. The model has no tools, and everything it receives or returns is treated as data. Paperwork drafts never contain the owner's note. Heir questions lose identifiers and anything repeating the note before they leave, the heir sees exactly what was sent, answers are rate-limited per account, and each answer's SHA-256 goes into a hash-chained action log. Tests in `services/backend/test/handover.test.ts` fail if any forbidden data reaches a request.
- **Opens claims on its own, as a decision:** once a check-in deadline has passed, the agent decides at each look whether to open claims now or allow a short grace (`services/backend/src/openDecision.ts`). It sees how long the owner has been overdue, how much grace is left, whether the owner's account signed anything on-chain since checking in (its nonce, read over gRPC), whether Balcon's "deadline missed" message reached them on Telegram, how long it has already waited, and how late this owner checked in on earlier periods, which the fixed rule ignores: an owner who often cuts it close may get a short grace with no on-chain sign, where the rule would open. Opening claims too early alarms heirs over an owner who simply forgot; waiting too long delays heirs. Bounds in code: grace is at most a quarter of the check-in interval and never more than three days, then claims open by rule; it only delays the agent's own `openChallenge` (heirs can open claims from their page at any time); the model sees numbers and booleans only; without a model a rule decides (grace only if the owner signed on-chain since checking in). Every decision, open or grace, is logged with its record like the liveness watch's. Runs 5, 7 and 9 in `docs/testnet-run.md` show it live (public log rows 6 to 25): grace while the owner had signed on-chain, open at once when they had not, claims opened when the cap ran out; run 9 adds the liveness watch reminding a real owner on Telegram first. In run 10 (log rows 33 to 36) the model parted from the rule for the first time: an owner with no on-chain sign but a habit of checking in at about 92% of the period got two short graces where the rule would have opened, then the model opened claims itself before the cap. The `openChallenge` itself carries the same checks as the heir's button (Balcon's own module, rate limits, the sponsor's daily cap), once per missed deadline.
- **Pays its own way:** earns fees over x402 and pays its own costs, including sponsoring: attestation, release and anchoring fees, and topping up the sponsor account from its fee earnings when it runs low, within the daily cap. Every top-up goes into the action log. It never touches the valuables' funds, which only the contract holds.

### Around the handover

- **Tells heirs and warns owners on Telegram:** a bot cannot message anyone first, so "Let them know" sends a one-time link that opens Balcon's bot; pressing Start links that chat to the heir's slot. Only the chat id is kept, never a name, and only the SHA-256 of each link token. When claims open, each linked heir gets one message with no details of what, how much or from whom ("Something was left to you. Open Balcon to receive it or to decline it."), with Accept and Decline buttons. After a decline, the backup or other heir is told. Owners who link get the agent's judged reminder (above), then one fixed reminder per stage (a fifth left, missed, claims open). /stop removes every link of a chat.
- **If they decline:** per valuable the owner picks a backup heir (proven by Concordium ID like any heir), a charity (a Concordium account the owner enters; on testnet any account labelled as the charity) or another of their heirs. The choice holds commitments only, and its SHA-256 is registered on-chain at setup (`GET /api/estates/{index}/{subindex}/fallbacks` lists the records to check). Declining takes the same ID proof as claiming, under its own request. The decline is anchored on-chain, naming the proof check and the fallback record it follows; then the agent attests the fallback, and the same waiting period runs before release. One decline per valuable.
- **Answers other agents:** agents with a Verified by Concordium badge on testnet can ask the public status of claims on one owner's valuables (open or not, and per valuable waiting, open, claimed, declined or released; never amounts, accounts or notes), paying a small fee per answer over x402 from their agent wallet. The status is public on-chain anyway; what the paid answer adds is Balcon's reading of it, with each answer's hash recorded in its action log, for an agent that acts on it, such as a bank's agent checking that a handover is genuine before acting on an heir's letter. See [docs/a2a.md](docs/a2a.md); run 4 in `docs/testnet-run.md` records a paid call from a second registered agent (badge `JyP9UhVt9th1697QYLXzF`).

## Honest limits

- The executor is trusted for the off-chain proof check: it verifies the heir's proof, then attests the claim on-chain.
- The heir's proof reveals their document number to Balcon's executor, which needs it to recompute the owner's salted commitment. The number is used for that check and not stored; only hashes (the commitment, the audit record anchor) go on-chain. A zero-knowledge set-membership proof would hide it, but Balcon would then have to hold the number in the clear to build the set, which the salted commitment is there to avoid.
- If the executor's key is lost or Balcon stops, valuables are not locked: in the contract's current module the owner can replace the executor while checking in, and a backup executor they name (a notary, say) can take over once Balcon has shown no sign of life (a ping, an attestation) for four waiting periods while claims are open. The owner's check-in still cancels every claim. The backup needs the estate's heir salts to check a proof; Balcon hands them over sealed to the backup's own backend (`saltEscrow.js seal`), so heirs then claim through the backup's site. Run 3 in `docs/testnet-run.md` shows the takeover on testnet: a ping, a too-early takeover refused by the contract, then the backup taking over, attesting and releasing to the heir. Run 6 shows the other side live: with Balcon's own agent named as backup, it took over by itself once the executor went quiet, checked the heir's ID proof, attested and released. The salt escrow between two backends is tested in code, not yet run on-chain. Estates created from the first module (`ff5c8383…`, runs 1 and 2) do not have this.
- If an heir declines, the contract trusts the agent to follow the owner's fallback, as it trusts it to check the proof. The choice and the decline are both on-chain, so anyone can check it did.
- The droplet can technically decrypt sealed notes and the commitment salts. The executor, sponsor and notes keys sit in `/etc/balcon/backend.env` on one droplet, readable by root and the service group only (mode 640). A leaked executor key plus a missed check-in could attest claims to the wrong account; the owner's check-in during the waiting period still cancels them. Hardware custody and a key split are phase 1 of `docs/go-live.md`.
- Testnet identities are not real identity documents.
- Valuables held by the contract are CCD only, until stablecoin support.
- For valuables held elsewhere, Balcon hands over what the heir needs to collect them, not the valuables themselves.
- An heir's credential must be valid beyond the current month (the SDK treats a credential as expired from the start of its expiry month).
- Concordium ID proofs travel over WalletConnect. `@walletconnect/sign-client`, pulled in by `@concordium/wallet-connectors`, is under the WalletConnect Community License from Reown, Inc., royalty-free for development and non-commercial use; a paid licence may apply above usage thresholds. `@walletconnect/modal` is deprecated by its publisher and comes in through `@concordium/wallet-connectors` 0.10.0.
- The Concordium ID app answers a proof request with an identity credential, which names no account to pay into, so heirs prove with the Concordium Wallet app instead: see `docs/concordium-wallet.md`.

## Path to mainnet

The full plan, with phases, dates and what each needs, is in [docs/go-live.md](docs/go-live.md). In short:

Each phase starts when the one before it is done; the dates are targets.

1. **Harden (Jan to Feb 2027):** an external security review of the contract and the executor; key custody so no single server can open a note or attest alone: the executor key in a hardware-backed key store, each note sealed to both Balcon and an independent custodian, salts under a separate key with a sealed copy at the backup executor (the table in `docs/go-live.md` says what is already built); two servers and off-site encrypted backups.
2. **Mainnet beta (Mar 2027):** the reviewed module on mainnet, the executor in the mainnet Agent Registry (`<10082,0>`), real identities proved from the Concordium Wallet (or the ID app, once it can name a payout account), fees in a protocol-level stablecoin.
3. **Pilot (Apr to Jun 2027):** 50 families through one notary practice or community association, with reminders and heir messages over the channels they already use.
4. **Professional executors (H2 2027):** notaries and lawyers run their own registered executor on the same contract under a licence.
5. **Smarter check-ins (after the pilot):** check-in intervals as long as a year, with the agent deciding when to ask from activity signals the owner opts into (social accounts, their own on-chain transactions, a trusted contact). Signals only time the reminders; the owner's check-in and the contract's deadline stay the rule.

## Pricing and fees: x402 on Concordium

Pricing per owner account: a one-time setup fee of 1,000 CCD and a yearly fee of 500 CCD. The first payment is one transfer of both, 1,500 CCD (about 3 euro at the CCD price used in `docs/go-live.md`); renewals are the yearly fee only, and each adds one year from the later of today or the current end date. The CCD amounts are re-set as CCD moves; mainnet will charge in a stablecoin. The amounts are `BALCON_SETUP_FEE_MICROCCD` and `BALCON_YEARLY_FEE_MICROCCD` on the backend.

- **Setup fee, once:** the executor's setup and the on-chain fees it pays for your heirs' claims, attestations and releases.
- **Yearly fee:** Balcon pays the fees for your edits and check-ins, and the executor watches your check-ins.

The owner pays over x402 in CCD, following Concordium's x402 integration flow.

1. `POST /api/owners/<account>/year` without payment answers `402` with the payment requirements (x402 version 2), in the JSON body and base64 in the `PAYMENT-REQUIRED` header: scheme `exact-txhash`, network `ccd:4221332d34e1694168c2a0c0b3fd0f27` (Concordium testnet), asset `CCD`, the amount due in microCCD (setup plus the first year for a new owner, else one year), and the executor account as `payTo`. `extra` states both amounts, whether this payment includes the setup fee, and what each covers.
2. The owner's wallet submits the CCD transfer and gets its transaction hash.
3. The client retries with a base64 Payment Payload in the `PAYMENT-SIGNATURE` header, as x402 version 2 defines (the backend also reads `X-PAYMENT`, the name in Concordium's guide): `{ "x402Version": 2, "accepted": <the requirements>, "payload": { "txHash": "<hash>" } }`.
   The scheme is named `exact-txhash` because its payload is the hash of a transfer the client already submitted; it is distinct from `@x402/concordium`'s `exact` scheme, whose payload is a signed transaction for the facilitator to submit. Balcon uses it because Concordium's wallets submit a transfer themselves and give the page only its transaction hash: the Browser Wallet's `sendTransaction` and the WalletConnect connector return a hash, and neither hands a web page a signed transaction to pass on. The hash is checked on the node, so the payment is just as final.
4. The backend reads the transaction from the node and adds a year only when it is finalized, succeeded, is a transfer of exactly the amount due to the executor, was sent by that owner account, and has not been counted before. Showing the same payment again changes nothing, so retries are safe. The answer carries a base64 `PAYMENT-RESPONSE` settlement. `GET /api/owners/<account>/year` reports the end date.

**Passkey in the same step.** With the browser wallet, the dashboard creates the passkey first and the fee transfer carries a memo: the CBOR text `balcon-passkey:` followed by SHA-256 of the passkey's registration challenge. The backend links the passkey only if the finalized transfer came from that account with exactly that memo, so paying also proves the account and logs in. The mobile wallet cannot send a transfer with a memo over WalletConnect (its handler accepts plain transfers, contract calls and token updates only), so mobile owners pay with a plain transfer and link the passkey with one wallet message signature.

**What a lapsed year changes.** Only sponsored edits (`editItems`, `addItem`, `updateItem`, `deposit`), new setups, and new heir or note uploads pause until renewal. Check-ins (wallet or one-tap), withdraw, setting the heartbeat key, heir claims, attest and release never read the year and keep working; `services/backend/test/lapsed.test.ts` runs each of them for a lapsed owner.

**Owner setup: three wallet moments, then none.** (1) Pay the setup fee and the first year in one transfer; with the browser wallet this also links the passkey. (2) Set up, which also sets this device's one-tap check-in key in the same signature. (3) Save all valuables, with their sealed notes and heirs, in one `editItems` call. After that the owner logs in with the passkey and checks in with one tap. The heir pays nothing and signs no transaction: they approve one proof in the Concordium Wallet app, from the account they receive into.

## Verify the contract

What the contract holds, who may call each entrypoint and the rules it enforces are in [docs/contract.md](docs/contract.md).

Current module `e26c71e7fadda0cc970b7df1b509921bd4c0ad3ccf444a9be5b0ec76c93a1acc`, deployed on testnet in transaction `0e313893a95adb2527641d715e942ec725c40e4f10ce38039cf36261111eea42`, from release `contract-1a20682` (run 3 uses it). The first module, which runs 1 and 2 used and whose estates are still served: `ff5c83834963b2a6c80d3192459c4c8fe31532bcd2016596aff07bc0d946252f`, deployed in transaction `f7c8dc0e290f3ea098136ca2b2f3fff0ead2be8a73b90c1e7eb77b6dd825a8da`, from release `contract-27e6696`.

1. **Read-back:** the deploy tool (`services/backend/src/deployModule.ts`) reads the module back from a testnet node and compares it byte for byte with the released file.
2. **Hash:** the module reference is the SHA-256 of the whole `module.wasm.v1` file: `sha256sum module.wasm.v1` prints it.
3. **Rebuild:** `cargo concordium verify-build --module module.wasm.v1` (cargo-concordium 5.0.0, Docker) rebuilds from the source archive linked in the module.

The recorded runs are in `docs/testnet-run.md`: setup and check-ins (1), an heir's claim to handover (2), the backup executor taking over (3), another agent paying Balcon over x402 for claim status (4), and the agent's open-or-grace decisions live (5); runs 6 to 12 follow there.

## Record keeping

Every proof request and proof check, every claim, decline, release and handover opening, and the head of the agent's hash-chained action log, at most every six hours (heir chat answers, paperwork drafts, sponsor top-ups, claims the agent opened, open-or-grace and liveness decisions, a backup's takeover) are anchored on-chain with `register_data` or recorded by the contract. The log itself is public: `GET /api/agent/log` serves each row's exact record (labels and hashes, never a person or account), so anyone can recompute every record hash and the chain, and `GET /api/agent/log/anchors` lists the `register_data` transactions holding its heads. For the agent's decisions (remind or wait, open or grace) the log also serves the decision record (the numbers it saw, the action and its reason), which must hash to the row's output hash. From the 9 Dec afternoon release on, each decision record also carries what "the owner signed on-chain since checking in" was read from: the owner's account, the check-in time, and the account's nonce when Balcon noted its baseline (with the time) and when it looked. The live check on /judges counts the transactions the owner's account signed in that window on testnet and shows whether they match the input. For the agent's own contract calls (claims it opened, a backup takeover) the log serves the record its hash covers, `{openClaims, deadline, tx}`, from the 9 Dec afternoon release on, so a reader can look the transaction up on testnet and see it is that call on that contract; the live check on /judges does this. The same check rebuilds each recorded contract's state from the contract's own logged events, read from Concordium's explorer API (CCDScan) and not from Balcon, then shows whether Balcon's `/api/estates` agrees. `services/backend/src/verifyAgentLog.ts` does all of this and reads each anchor back from a testnet node. The Agent Registry adds a route from the agent to its owner, a Concordium account, and every Concordium account traces back to an identity verified by an approved identity provider. It is the kind of automatic, lifetime record that [EU AI Act Article 12](https://ai-act-service-desk.ec.europa.eu/en/ai-act/article-12) asks of high-risk AI systems, so what the agent did can be traced afterwards; Balcon does not claim to be one.

## Sealed notes

Each valuable can carry a note for the heir: where it is, who holds it, what to bring. The owner writes it in the dashboard and it is sealed in the browser before it is sent.

- **Encryption:** ECDH on P-256 with a fresh key per note, HKDF-SHA256, then AES-256-GCM. The network, contract index, subindex and the heir's nominee commitment are bound in as additional data, so a note cannot be moved to another contract or another heir. Format: `BALCONN1`, the 65-byte ephemeral public key, a 12-byte nonce, then ciphertext and tag.
- **On-chain:** only the SHA-256 of the sealed note, as the item's `sealed_hash`, in the same single `editItems` call.
- **Opening:** the backend opens a note only after the item's on-chain release, only for the heir it was released to, and only if the stored bytes hash to the on-chain `sealed_hash`.
- **Honest limit:** the droplet holds the notes key (`BALCON_NOTES_KEY`), so it can technically decrypt any stored note. The release check is enforced in code, not by cryptography. Splitting that key or moving it to hardware is on the path to mainnet in `docs/go-live.md`.
- **Handover plan:** once a valuable is released, the heir's browser (holding the access token issued when the claim was confirmed) opens a plan: steps and a letter draft. The wording comes from `openai/gpt-oss-120b` on Groq, called with plain `fetch`, or from a fixed template if no `GROQ_API_KEY` is set or the call fails. The model receives only the valuable's kind (CCD kept by the contract, or held elsewhere) and whether a note exists, and writes with placeholders. The droplet fills in the decrypted note, amount, payout account and release transaction after the response. **Note contents never leave the droplet:** no note text, heir name, document number, commitment input or account address is ever sent to the model provider, and `services/backend/test/handover.test.ts` fails if a request body to Groq holds any of them. The model has no tools; its output is parsed against a strict schema and shown as plain text. The first opening of each plan is logged on-chain with `register_data`: the SHA-256 of a record naming the contract, the valuable, the model and the template, never the note.
- **No secrets:** the dashboard blocks notes that write out a seed phrase, private key, password or PIN. Saying where they are kept is fine. The owner cannot read a note back. Demo notes are fake data only.

## Liveness watch

The owner dashboard re-checks the check-in deadline every 15 seconds and warns as it nears: "check in soon" once a quarter of the interval is left, "check in now" at a tenth, and a plain alert once the deadline has passed (the contract then refuses one-tap check-ins, so only the wallet works). It also says when the next check-in must come from the wallet because one-tap check-ins are used up, and one tap before that. Once claims are open it says how many valuables are claimed and when the first handover is due, and that a wallet check-in cancels every claim not yet handed over. Owners who link Telegram also get the agent's judged reminder and the fixed ones (see The executor agent and Also built); there is no email or other outreach on testnet.

## Repository

- `contracts/balcon_estate`: the contract and its tests, with deliberate-break checks (`scripts/mutation_check.py`).
- `services/backend`: the executor (claims, sponsor, x402, notes, agent tasks), deployed to a droplet as release `backend-<commit>`.
- `apps/web`: the site on Vercel.
- `docs`: the contract and heir commitment spec (`docs/contract.md`), the plan for going live, the end-to-end runbook, the run record, agent registration, agent to agent status, the Concordium Wallet investigation, the video script, screenshots and the brand kit.
- `video`: the source of the demo video (Remotion).
- `spec`: the heir commitment test vectors that the backend and web tests both check.

## Brand

The loop mark and the wordmark: an ink line that makes one loop and carries on in brass, passed on from left to right, beside "Balcon" in Instrument Serif. No arch and no keyhole. Balcon comes from blanco, white, so the light theme is snow white with ink and heirloom brass. The kit (mark, wordmark, app icon, avatar, social card, banner, light and dark) is in `docs/brand/kit`.

## Fonts

Self-hosted in `apps/web/public/fonts`, each under the SIL Open Font License 1.1 (licence files alongside).

| File | Source | SHA-256 |
| --- | --- | --- |
| `InstrumentSerif-Regular.woff2` | https://raw.githubusercontent.com/Instrument/instrument-serif/65c0ef225f386a3c7e87570a4aa9cc0262c2fd81/fonts/webfonts/InstrumentSerif-Regular.woff2 | `ca21b99b0d6b88a0dc34cebfe48104611e5c7f8f92746bed26c37aa470174322` |
| `InstrumentSerif-Italic.woff2` | https://raw.githubusercontent.com/Instrument/instrument-serif/65c0ef225f386a3c7e87570a4aa9cc0262c2fd81/fonts/webfonts/InstrumentSerif-Italic.woff2 | `4f7aacc18d491dea8778bbc591db87b9455625899ed5f913957e7fd82604c294` |
| `Geist-Variable.woff2` | https://raw.githubusercontent.com/vercel/geist-font/ef2597cfc42f4797676df105517ccc0a1cfa6569/packages/next/dist/fonts/geist-sans/Geist-Variable.woff2 | `2ffebe993e969069a9789d15164b7715d42491b5835516c5e3b935d5f81b05f1` |
| `GeistMono-Variable.woff2` | https://raw.githubusercontent.com/vercel/geist-font/ef2597cfc42f4797676df105517ccc0a1cfa6569/packages/next/dist/fonts/geist-mono/GeistMono-Variable.woff2 | `afaacc4c5fbba89d2ebf7a02dc4070208540874592a5504d57175782fe893101` |
| `OFL-InstrumentSerif.txt` | https://raw.githubusercontent.com/Instrument/instrument-serif/65c0ef225f386a3c7e87570a4aa9cc0262c2fd81/OFL.txt | licence |
| `OFL-Geist.txt` | https://raw.githubusercontent.com/vercel/geist-font/ef2597cfc42f4797676df105517ccc0a1cfa6569/OFL.txt | licence |
