# Balcon: Build Plan

As of Dec 5, 2026. Owner: Eddy (UEddy). Exported from the live build plan doc.

## Ground rules

- **Deadline:** Wed 9 Dec 2026, 23:59 UTC (Thu 10 Dec, 00:59 Lagos). Late entries are not judged. Target submit: Wed 9 Dec, 18:00 UTC.
- **Chain:** Concordium testnet only. No other chain, no bridge.
- **Spend:** zero. Testnet CCD from the faucet, free hosting tiers that need no card.
- **Keys:** Balcon never stores seed phrases, private keys or passwords for anything. The sealed vault holds locations and instructions only. The sponsor key and executor key live in server env vars, never in the repo.
- **Commits:** authored as Eddy, no Claude attribution anywhere (commits, PRs, README, video).
- **Copy:** no em or en dashes in code, README or site copy; a CI grep fails the build if one appears.
- **Scope:** one flow done end to end beats extra features. Anything not in the milestone list waits for the grant phase.
- **Credits:** the README, video and submission credit no other project or person.

## What Balcon is

Balcon is an accountable executor agent that hands a family's valuables to the right verified heir when the owner goes quiet, and pays them out without the heir needing any crypto.

**One-liner:** A verified AI executor that releases your family's valuables (on-chain CCD, plus the map to gold, silver, Bitcoin and documents) to the heir who proves who they are on Concordium.

**The problem.** Families lose assets when the one person who knew where everything was dies. Gold sits in a bank box nobody knew about. Bitcoin is gone because nobody knew which device held it. Existing dead-man switches release secrets to whoever holds a link, with no proof the claimant is the named heir.

**The one flow:**

1. **Family map.** The owner lists items of any type (CCD, gold, silver, Bitcoin, property, bank box, documents) and names a nominee per item, by identity details, not by wallet.
2. **On-chain item.** CCD is deposited into the Balcon estate contract, which pays it out itself.
3. **Off-chain items.** Each gets sealed instructions: where it is, who holds it, what to bring. Never seed phrases or keys.
4. **Owner goes quiet.** The owner checks in on a set interval. A missed check-in opens a challenge period; the owner can cancel at any time while alive.
5. **Heir claims.** The heir proves identity with Concordium ID. The executor agent compares the revealed document number against the owner's sealed record; nothing personal goes on-chain. Fees are sponsored, so the heir needs no CCD.
6. **Release.** After the challenge period the contract pays the CCD to the heir's account and the agent decrypts that heir's sealed notes and turns them into a step-by-step handover plan for each item. Every step is anchored on-chain.

**Who it is for:** families with mixed holdings in places where probate is slow or informal, starting with diaspora households that hold assets across countries.

## Verified facts with sources

Every building block Balcon needs exists today on Concordium. Items marked **Recheck** must be confirmed live before code depends on them.

| Fact | What it means for Balcon | Source |
| --- | --- | --- |
| CIS-8004 agents are CIS-2 NFTs; Agent Card JSON is hosted at agent_uri with its SHA-256 anchored on-chain. Mainnet registry 10082, CIS-8 key registry 10081. | The Balcon executor is registered as an agent with a hashed card describing its duties. | [Agent Registry docs](https://docs.concordium.com/en/mainnet/technical-reference/agent-registry/index.html), [Agent Card](https://docs.concordium.com/en/mainnet/technical-reference/agent-registry/agent-card.html) |
| A testnet registry UI runs at testnet-agent-registry.concordium.com. Testnet contract <12802,0> came from an earlier check. | Register the executor there. **Recheck the testnet index.** | [Testnet registry](https://testnet-agent-registry.concordium.com/) |
| Verifiers request ZK proofs from the Concordium ID app; statements include reveal, range and set membership. The Verify and Access tutorial shows revealing a national ID number. | Heir proof = reveal nationalIdNo (or idDocNo) to the executor backend only. | [Create proofs](https://docs.concordium.com/en/mainnet/how-to/web3-id/create-proofs.html), [Verify and Access extra steps](https://docs.concordium.com/en/mainnet/tutorials/verify-access/additional-steps.html) |
| The V1 verification request is created and anchored on-chain (`VerificationRequestV1.createAndAnchor`). | Each heir claim leaves an on-chain anchor without personal data. | [web-sdk verifiable presentations](https://docs.concordium.com/concordium-node-sdk-js/12.0.0/pages/verifiable-presentations.html) |
| Protocol-level sponsored transactions need @concordium/web-sdk 12.0.0 or later (`Transaction.sponsor`); the sponsor key stays on a backend. | Heir and owner sign; the Balcon sponsor pays the fee. | [Sponsored transactions tutorial](https://docs.concordium.com/en/mainnet/tutorials/protocol-level-sponsored-transactions/index.html), [Sponsor service](https://docs.concordium.com/en/mainnet/tutorials/protocol-level-sponsored-transactions/set-up-a-sponsor-service.html) |
| @x402/concordium implements the exact scheme in native CCD. | The executor fee is charged in CCD over x402. **Recheck the package and version on npmjs.com.** | [Concordium x402 docs](https://docs.concordium.com/en/mainnet/docs/integration/x402%20integration/x402-integration.html) |
| concordium-std latest is 10.1.0; cargo-concordium 4.0.0 is the latest release found (MSRV 1.73). | Pin `concordium-std = "10.1"`. **Recheck with `cargo concordium --version` after install.** | [concordium-std](https://docs.rs/crate/concordium-std/latest/features), [cargo-concordium](https://lib.rs/crates/cargo-concordium) |
| Testnet CCD: Browser Wallet, Activity, Request CCD; 20,000 CCD, once per account with no prior incoming transfers. | Fund owner, sponsor, executor and heir accounts first, before any transfers between them. | [Request test CCD](https://docs.concordium.com/en/mainnet/tutorials/plt/request-ccd.html) |
| Smart contracts hold CCD and CIS-2 tokens but not PLTs; Protocol-Level Locks reach mainnet 27 Jan 2027. | The estate holds CCD for now; stablecoin estates wait for Locks. | Earlier research |
| Accounts created from one identity are unlinkable, and testnet identity providers do not check real documents. | Matching uses a revealed document number, not account identity; the demo states this limit. | Earlier research |

## Architecture

```mermaid
flowchart TB
  owner["Owner<br/>family map, sealed notes<br/>deposits CCD, checks in"]
  heir["Heir<br/>proves ID in Concordium ID<br/>needs no CCD"]
  exec["Executor agent<br/>CIS-8004 agent, Verified badge<br/>AI guide, attests by proof"]
  sponsor["Sponsor service<br/>pays the heir's tx fees<br/>Balcon contract only"]
  subgraph testnet["Concordium testnet"]
    contract["balcon_estate contract<br/>holds CCD, pays attested heir"]
    anchors["register_data anchors every step:<br/>setup, check-in, claim, release"]
  end
  owner -- "x402 fee" --> exec
  heir -- "ID proof" --> exec
  heir -- "claim, no CCD" --> sponsor
  exec --> sponsor
  owner -- "deposit, check in, cancel" --> contract
  exec -- "attest heir" --> contract
  sponsor -- "release, sponsored" --> contract
```

Money leaves the estate contract only for an attested heir. The owner pays the executor over x402, and the executor spends that CCD through the sponsor so the heir pays nothing. Only the contract moves estate funds, and only to the heir the executor attested.

## Executor agent

The executor is an AI agent with one boundary it cannot cross: it never decides who gets paid. The contract and a deterministic proof check handle the money; the agent handles everything a human executor would do around it.

**What the agent does**

| Task | When | Output |
| --- | --- | --- |
| Liveness watch | Before the check-in deadline | Escalating reminders to the owner, then a question to a named backup contact; opens the challenge only after both go unanswered |
| Handover plan | After on-chain release | Turns the owner's loose notes ("gold is in the bank box in Uyo, my brother has the key") into a plan for each item: where to go, who to contact, what to bring |
| Paperwork drafts | After release | Letters to the bank or custodian and a note to whoever holds a key, ready for the heir to send |
| Heir guide | Until every item is collected | Answers the heir's questions and tracks each item from released to collected, each status change anchored with register_data |
| Pays its own way | Throughout | Earns the setup fee over x402 in CCD and spends it sponsoring the heir's transactions |

**Hard limits on the agent**

- The model has no tool that calls attestClaim, release or withdraw. attestClaim runs only from the deterministic proof-match code path.
- Sealed notes stay encrypted until the on-chain release event for that item; the model sees only the released items for the heir it is talking to.
- Heir chat input is treated as untrusted: the agent's tools are read-only over released items plus drafting, so a prompt injection cannot move funds or reveal other items.
- Every agent action (reminder sent, plan issued, item status) is logged and hashed on-chain, so its conduct is auditable against its Agent Card.

**Model.** A hosted model on a free tier that needs no card; research current options from official provider pages, recommend one, Eddy picks.

## Brand and product design

The bar is a product a top-tier VC would fund: calm, precise and trustworthy like Mercury, Ramp and Stripe, with an identity people recognise before they see the logo. Inheritance is grief and relief, so the design feels quiet and certain, never flashy.

**Identity (options; Eddy picks)**

- **Core motif: the threshold.** A balcony is the edge between inside and outside, like the handover between generations. The mark is one bold arch (a doorway or balcony opening) with a keyhole cut at its centre, drawn in flat Saul Bass style shapes. The arch repeats as a frame for item cards, the hero image and video transitions.
- **Palette:** near-black ink, warm paper cream, and one accent, heirloom brass. Brass appears only where value moves (release, payout, the agent's badge), so colour carries meaning.
- **Type:** an editorial serif for headlines (Fraunces or Instrument Serif, both open licence) with a clean sans for UI and a mono for on-chain data (addresses, hashes, timestamps). Fonts bundled, not loaded from a CDN.
- **Mood references (thinking, not visuals):** A24 film atmosphere for restraint and silence, Saul Bass for bold shape storytelling.
- **Deliverables:** SVG logo mark and wordmark (light and dark), favicon, social card, and a DESIGN.md with tokens that the app, landing page and video all share.

**Inspiration sources (Eddy's list)**

mobbin.com for patterns (how Mercury, Ramp, Stripe and Wise design verification, approvals, audit trails and payouts), 21st.dev, magicui.design, reactbits.dev and uiverse.io for components and motion, inspora.design and designeer.xyz for brand mood. Copy patterns and thinking, never a product's visuals. Copy-paste component code into the repo and read it; no runtime UI dependencies that can change underneath us.

**Landing page (before, shift, after)**

1. **Hero, the before.** "When someone dies, the map dies with them." One line on gold in a bank box nobody knew about. Primary button: see a live estate on testnet.
2. **The shift.** Balcon in one sentence, with the arch animation opening on a family map.
3. **The after.** The heir's view: proof on a phone, CCD received with no wallet funding, and the agent's handover plan with drafted letters.
4. **Live proof strip** (where other sites put logos): contract address, executor's Agent Registry entry and Verified badge, last on-chain anchor time, all read live from testnet.
5. **Why it is safe:** the owner always wins; the AI never decides who gets paid; nothing personal on-chain.
6. **For judges:** link to the judges' path.

One motion rule: motion explains something (the arch opening, value moving, a check passing) or it goes. Respect prefers-reduced-motion. No invented stats, logos or testimonials.

**Dapp screens**

| Screen | User | What it must show |
| --- | --- | --- |
| Family map | Owner | Every item as an arch-framed card: type, nominee (masked), sealed-note status, CCD held |
| Item editor and sealed note | Owner | Plain-language notes with a live warning if text looks like a seed phrase or key, blocking save |
| Heartbeat | Owner | Next check-in, one-tap check in, backup contact, cancel |
| Claim | Heir | Concordium ID QR proof, fees covered, clear status at each step |
| Handover plan | Heir | Per-item steps, drafted letters, chat with the agent, item status from released to collected |
| Agent ledger | Anyone | Every agent action with its on-chain anchor link, Agent Card hash check, badge status |

Every screen has empty, loading and error states, works at 360px wide, and supports light and dark themes.

## Judges' path and completion bar

A judge must see the whole story work on testnet in under 3 minutes without installing anything, and be able to check every claim on-chain.

**/judges page: "Judge it in 3 minutes"**

1. **A live demo estate** already funded on testnet, with short timers, showing its current state.
2. **The impostor:** a recorded claim with the wrong document number, refused, with the anchor link.
3. **The real heir:** a completed claim with the proof request anchor, attestation, challenge window and release, each step linked to CCDExplorer.
4. **The owner wins:** a second estate where a check-in during the challenge voided the claim, linked on-chain.
5. **The agent's record:** its Agent Registry entry, Verified badge, Agent Card hash matched live against the on-chain hash, and its action ledger.
6. **Try it yourself (optional):** a fresh estate in one click for judges who have the Concordium ID app with a testnet identity, with the exact steps.

Every number and status on the page is read live from testnet, not typed.

**Completion bar (all must be true before submitting)**

- [ ] Full flow passes as one scripted end-to-end run on testnet, recorded with transaction links
- [ ] All contract tests and backend tests pass in CI, plus the dash check and gitleaks
- [ ] Landing page, dapp and /judges open logged out on a clean browser, desktop and 360px phone
- [ ] Zero console errors, no dead links, no placeholder text, every state designed
- [ ] Always-on services (agent, sponsor) running off Eddy's PC with a health check
- [ ] README: what it is, judge in 3 minutes, architecture, Concordium components used, setup, honest limits, path to production
- [ ] Video under 3:00, public; CCDExplorer link public; description names every Concordium component used
- [ ] A fresh-eyes review against the rubric and this list, by a reviewer that did not build it

## Contract spec

One Rust contract, `balcon_estate`, built with concordium-std 10.1 and tested with concordium-smart-contract-testing. The owner controls everything while alive. Funds go only to a heir the executor attested, and only after a challenge window. The executor can never receive estate funds.

**State**

| Field | Type | Purpose |
| --- | --- | --- |
| owner | AccountAddress | Only account that can deposit, edit, check in, cancel, withdraw |
| executor | AccountAddress | The registered agent's account; only account that can attest a claim |
| checkin_interval | Duration | Time allowed between check-ins (minutes on testnet for the demo) |
| challenge_period | Duration | Wait between attestation and release |
| last_checkin | Timestamp | Reset by every check-in |
| status | Active, Challenge{since}, Settled | Lifecycle state |
| items | StateMap<ItemId, Item> | One entry per family item |

**Item:** `kind` (Ccd or OffChain), `amount` (CCD held, zero for off-chain), `nominee_commitment` (SHA-256 of salt and the heir's document number, so no personal data on-chain), `sealed_hash` (SHA-256 of the encrypted instructions), `attestation` (heir account, proof anchor hash, time) or none, `released` flag.

**Entrypoints**

| Entrypoint | Caller | Rule |
| --- | --- | --- |
| init | owner | Sets executor and both durations; executor must differ from owner |
| addItem / updateItem | owner | Only while Active |
| deposit (payable) | owner | Adds CCD to a Ccd item, only while Active |
| checkIn | owner | Resets last_checkin; in Challenge it returns status to Active and clears every attestation |
| openChallenge | anyone | Only when now > last_checkin + checkin_interval |
| attestClaim | executor | Only in Challenge; records heir account and proof anchor hash for one item; heir cannot be owner or executor |
| release | anyone | Only when the item's attestation is older than challenge_period and status is still Challenge; pays amount to the attested heir, sets released |
| withdraw | owner | Only while Active; returns CCD from an item |
| view | anyone | Returns status and items without personal data |

Every state change logs an event, so CCDExplorer shows the whole history.

**Invariants**

1. While Active, no CCD leaves the contract except through withdraw by the owner.
2. CCD for an item goes only to that item's attested heir, never to the executor.
3. A check-in by the owner before release always wins and voids pending attestations.
4. Total paid per item never exceeds what was deposited for it.
5. No name, document number or location is ever stored in contract state.

**Tests (must pass before deploy)**

- [ ] Owner-only calls rejected for every other account
- [ ] openChallenge rejected before the interval ends, accepted after
- [ ] attestClaim rejected from non-executor and while Active
- [ ] release rejected before challenge_period, pays the heir after
- [ ] checkIn during Challenge voids attestations; later release fails
- [ ] attestClaim naming the executor or owner as heir is rejected
- [ ] Double release of one item fails
- [ ] Withdraw blocked once Challenge starts

## Security model and honest limits

The executor agent is the one trusted party. Balcon limits what it can do and makes every action it takes public and attributable.

**Threats and controls**

| Threat | Control |
| --- | --- |
| Executor attests the wrong heir | Challenge period plus owner check-in voids it; the executor cannot pay itself; its Verified badge ties it to an accountable human; every attestation is on-chain |
| Impostor heir | Must produce a Concordium ID proof revealing a document number that hashes to the owner's commitment; the request is anchored on-chain |
| Owner is alive but busy | Long default interval, reminders before the deadline, one-tap check-in, owner cancel at any point before release |
| Leak of sealed instructions | Encrypted at rest with a per-item key held by the executor backend; released only after on-chain release; never contains seeds or keys |
| Sponsor key abuse | Sponsor service signs only Balcon contract calls on the testnet contract address, with a per-account rate limit |
| Personal data on-chain | Only salted hashes and anchors on-chain; the revealed document number is checked in memory and not stored |
| Secrets in the repo | Keys only in server env vars; gitleaks runs in CI |

**Honest limits (stated in the README and the video)**

- The contract trusts the executor's off-chain proof check. It cannot verify the ZK proof itself.
- Testnet identity providers do not check real documents, so the demo heir is a test identity.
- The estate holds CCD, not stablecoins, because contracts cannot hold PLTs. Protocol-Level Locks (mainnet 27 Jan 2027) are the path to stablecoin estates.
- Off-chain items are only as safe as the instructions the owner writes. Balcon releases the map, not the gold.
- If the owner loses their document details, the heir commitment must be redone while the owner is alive.

## Milestones (UTC)

| When | Work |
| --- | --- |
| First sessions | Toolchain verified; contract and all tests passing locally |
| Next | Executor backend (proof request and match, attestClaim, anchors, sealed-note encryption), sponsor service, x402 setup fee |
| Dec 8, 11:00 | Scope freeze: no new features after this |
| Dec 8, 13:00 to 21:00 | Web app and landing page, AI agent tasks, Agent Card, testnet registry registration |
| Dec 9, 07:00 | Anything not working is cut |
| Dec 9, 07:00 to 13:00 | Full testnet run recorded, CCDExplorer link, video assets |
| Dec 9, 18:00 | Target submit |
| Dec 9, 23:59 | Deadline |

## Submission package

Five public items are due by Wed 9 Dec, 23:59 UTC. Each one has an owner check before it is submitted.

| Item | Contents | Check |
| --- | --- | --- |
| Description | Problem, the one flow, Concordium components used (CIS-8004 agent with Verified badge, Concordium ID reveal proof, sponsored transactions, x402 in CCD, register_data anchors, Rust estate contract) | Every component named is visible in the demo |
| Public repo | `UEddy/Balcon`: contract, tests, executor backend, sponsor service, web app, README with setup and honest limits | Opens logged out; no secrets (gitleaks clean); no Claude attribution; no dashes |
| Demo video (max 3:00) | Before: a family can't find the gold. Shift: Balcon. After: owner goes quiet, heir proves identity with no CCD, gets paid, receives the map. Made in Remotion with an ElevenLabs voiceover | Under 3:00, public link, opens logged out |
| CCDExplorer link | The testnet contract instance, showing deposit, challenge, attestation and release events | Opens logged out, shows the full run |
| Path to production | Mainnet registry 10082, real Concordium ID, Locks for EURQ estates from Jan 2027, executor fee model, partner route via notaries and diaspora banking apps | Every claim has a date or a source |

## Rubric scorecard and decisions

The current scope averages about 8.6. Payments is the weakest part, and closing it is the main open decision.

The executor's AI tasks answer the brief's first line (an AI agent made accountable). Without them the executor is a deterministic backend with a registry badge, and judges can call that a service, not an agent.

| Criterion | Score now | What lifts it |
| --- | --- | --- |
| Depth of integration | 9 | Already uses identity, Agent Registry and payments together; the claim's proof request is anchored on-chain |
| Path to production on mainnet | 8.5 | Name the mainnet registry, Locks date, fee model and first partner type in the write-up |
| Works end to end | 7.5 | Freeze scope by Dec 8 noon; full run recorded on testnet with the CCDExplorer link |
| Usefulness | 9.5 | Real family problem; the demo story shows a loss, not a feature list |
| **Average** | **about 8.6** | |

**Open decisions (Eddy decides)**

- [ ] **Executor payments.** Recommended: the owner pays the executor's setup fee over x402 in CCD to its agentWallet, and the executor uses that balance to sponsor the heir's fees. The agent then both gets paid and pays on its own, and the contract invariant (executor never takes estate funds) stays intact. Alternative: a capped fee taken from the estate at release, which breaks that invariant.
- [ ] **Heir attribute.** nationalIdNo or idDocNo for the reveal proof. Use whichever the testnet test identity actually holds; check in the Concordium ID app.
- [ ] **Demo timings.** Recommended: 3 minute check-in interval and 2 minute challenge period, so the full run fits in one take.
- [ ] **Hosting.** A free host that needs no card for the always-on services, or a droplet.
- [ ] **AI model.** A free-tier hosted model that needs no card.
- [ ] **Brand.** Mark, palette and typefaces from the options above.
