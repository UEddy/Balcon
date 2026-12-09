# Balcon: Build Plan

As of Dec 5, 2026. Owner: Eddy (UEddy). Updated Dec 5 with verified versions and decisions.

## Ground rules

- **Deadline:** Wed 9 Dec 2026, 23:59 UTC (Thu 10 Dec, 00:59 Lagos). Late entries are not judged. Target submit: Wed 9 Dec, 18:00 UTC.
- **Chain:** Concordium testnet only. No other chain, no bridge.
- **Spend:** zero. Testnet CCD from the faucet, free hosting tiers that need no card.
- **Keys:** Balcon never stores seed phrases, private keys or passwords for anything. The sealed vault holds locations and instructions only. The sponsor key and executor key live in server env vars, never in the repo.
- **Commits:** authored as Eddy (UEddy), no tool attribution anywhere (commits, PRs, README, video).
- **Copy:** no em or en dashes in code, README or site copy; a CI grep fails the build if one appears.
- **Scope:** everything in this plan ships; nothing is cut. Anything not in this plan waits for the grant phase.
- **Build order:** riskiest first. (1) Contract and tests. (2) Full end-to-end flow on testnet with plain screens. (3) AI agent tasks. (4) Design polish on every screen, /judges and the landing page. Polish waits until the end-to-end run works, but it is not optional.
- **Explorer links:** testnet links use https://testnet.ccdscan.io, in docs, /judges and scripts. Source: Concordium's official Agent Registry service (https://agent-registry-mcp.concordium.com/mcp) gives this address as its testnet explorer_base. Link paths are taken only from that service or the explorer itself, never guessed.
- **Testnet access:** everything that touches testnet (deploy, setup, end-to-end run, agent, sponsor) runs on Eddy's droplet, one command per script. Artifacts are built in CI, never on the droplet.
- **Credits:** the README, video and submission credit no other project or person.

## What Balcon is

Balcon is an accountable executor agent that hands a family's valuables to the right verified heir when the owner goes quiet, and pays them out with no CCD and no fees needed from the heir.

**One-liner:** A verified AI executor that releases your family's valuables (on-chain CCD, plus the map to gold, silver, Bitcoin and documents) to the heir who proves who they are on Concordium.

**The problem.** Families lose assets when the one person who knew where everything was dies. Gold sits in a bank box nobody knew about. Bitcoin is gone because nobody knew which device held it. Existing dead-man switches release secrets to whoever holds a link, with no proof the claimant is the named heir.

**The one flow:**

1. **Family map.** The owner lists items of any type (CCD, gold, silver, Bitcoin, property, bank box, documents) and names a nominee per item, by identity details, not by wallet.
2. **On-chain item.** CCD is deposited into the Balcon estate contract, which pays it out itself.
3. **Off-chain items.** Each gets sealed instructions: where it is, who holds it, what to bring. Never seed phrases or keys.
4. **Owner goes quiet.** The owner checks in on a set interval. A missed check-in opens a challenge period; the owner can cancel at any time while alive.
5. **Heir claims.** The heir proves identity with Concordium ID. The executor agent compares the revealed document number against the owner's sealed record; nothing personal goes on-chain. The heir needs no CCD, pays no fees and signs nothing: the heir only approves the proof request in the Concordium ID app; the executor submits attestClaim and, after the challenge period, release, paying those fees from the owner's setup fee. The payout goes to the account behind the verified proof.
6. **Release.** After the challenge period the contract pays the CCD to the heir's account and the agent decrypts that heir's sealed notes and turns them into a step-by-step handover plan for each item, filling in the note on the droplet; the model never sees it. Each plan's first opening is anchored on-chain.

**Who it is for:** families with mixed holdings in places where probate is slow or informal, starting with diaspora households that hold assets across countries.

## Verified facts with sources

Every building block Balcon needs exists today on Concordium. Items marked **Recheck** must be confirmed live before code depends on them.

| Fact | What it means for Balcon | Source |
| --- | --- | --- |
| CIS-8004 agents are CIS-2 NFTs; Agent Card JSON is hosted at agent_uri with its SHA-256 anchored on-chain. Mainnet registry 10082, CIS-8 key registry 10081. | The Balcon executor is registered as an agent with a hashed card describing its duties. | [Agent Registry docs](https://docs.concordium.com/en/mainnet/technical-reference/agent-registry/index.html), [Agent Card](https://docs.concordium.com/en/mainnet/technical-reference/agent-registry/agent-card.html) |
| A testnet registry UI runs at testnet-agent-registry.concordium.com. Testnet CIS-8004 registry <12802,0> and CIS-8 key registry <12801,0>, confirmed Dec 5 from the registry UI's own config. | Eddy registers the agent from his own testnet wallet, so the NFT owner is a person; the executor account is set as the agent's wallet. | [Testnet registry](https://testnet-agent-registry.concordium.com/) |
| CIS-8004 (draft, May 2026): `setAgentURI(token_id, agent_uri, metadata_hash)` is owner-only and replaces both fields (an absent field clears it); `setAgentWallet` is owner-only and needs a signature from the new wallet account over a 162-byte message tagged "CIS-8004/v1/setAgentWallet"; `register` mints to the sender and sets the sender as agent wallet. The spec does not define how metadata_hash is computed; the Agent Card page says SHA-256 of the served bytes. | After registering, Eddy's wallet calls setAgentURI with the card that lists the agentId and its new hash; the executor signs the setAgentWallet message on the droplet. | [CIS-8004](https://proposals.concordium.com/CIS/cis-8004.html), [Agent Card](https://docs.concordium.com/en/mainnet/technical-reference/agent-registry/agent-card.html) |
| Every Concordium account is created from an identity issued by an identity provider; on testnet identities come from the Test IDP. | Wording everywhere: the agent is "registered and owned by an identity-verified Concordium account" (testnet: Test IDP identity). Wherever this wording appears (landing page, /judges, README, video description) it carries the glossary quote and link in the next column. | [Concordium docs, Glossary: Concordium ID](https://docs.concordium.com/en/mainnet/technical-reference/glossary.html): "All users must obtain a Concordium ID through identity verification with an approved identity provider before they can create and use accounts on the blockchain." |
| Verifiers request ZK proofs from the Concordium ID app; statements include reveal, range and set membership. The Verify and Access tutorial shows revealing a national ID number. | Heir proof = reveal nationalIdNo (or idDocNo) to the executor backend only. | [Create proofs](https://docs.concordium.com/en/mainnet/how-to/web3-id/create-proofs.html), [Verify and Access extra steps](https://docs.concordium.com/en/mainnet/tutorials/verify-access/additional-steps.html) |
| The V1 verification request is created and anchored on-chain (`VerificationRequestV1.createAndAnchor`). | Each heir claim leaves an on-chain anchor without personal data. | [web-sdk verifiable presentations](https://docs.concordium.com/concordium-node-sdk-js/12.0.0/pages/verifiable-presentations.html) |
| Protocol-level sponsored transactions need @concordium/web-sdk 12.0.0 or later (`Transaction.sponsor`); pinned 12.1.0. The sponsor key stays on a backend. | The owner signs wallet transactions; the Balcon sponsor pays the fee. The heir signs nothing. | [Sponsored transactions tutorial](https://docs.concordium.com/en/mainnet/tutorials/protocol-level-sponsored-transactions/index.html), [Sponsor service](https://docs.concordium.com/en/mainnet/tutorials/protocol-level-sponsored-transactions/set-up-a-sponsor-service.html) |
| @x402/concordium implements the exact scheme in native CCD. Version 2.33.0 confirmed on npmjs.com Dec 5 (needs @x402/core ~2.33.0 and @concordium/web-sdk ^12). | The executor fee is charged in CCD over x402. | [Concordium x402 docs](https://docs.concordium.com/en/mainnet/how-to/integrations/x402-integration.html) |
| concordium-std 11.0.0, cargo-concordium 5.0.0 and concordium-smart-contract-testing 5.0.0 (all Oct 2026, MSRV 1.85), confirmed on crates.io Dec 5. Contracts are `#![no_std]` and build for `wasm32v1-none`. | Pin these exact versions, Rust 1.85 or later, target `wasm32v1-none`. | [crates.io](https://crates.io/crates/concordium-std), [concordium-std changelog](https://github.com/Concordium/concordium-rust-smart-contracts/blob/main/concordium-std/CHANGELOG.md), [cargo-concordium changelog](https://github.com/Concordium/concordium-smart-contract-tools/blob/main/cargo-concordium/CHANGELOG.md) |
| Testnet CCD: Browser Wallet, Activity, Request CCD; 20,000 CCD, once per account with no prior incoming transfers. | Fund owner, sponsor, executor and heir accounts first, before any transfers between them. | [Request test CCD](https://docs.concordium.com/en/mainnet/tutorials/plt/request-ccd.html) |
| Smart contracts hold CCD and CIS-2 tokens but not PLTs; Protocol-Level Locks reach mainnet 27 Jan 2027. | The estate holds CCD for now; stablecoin estates wait for Locks. | Earlier research |
| Accounts created from one identity are unlinkable, and testnet identity providers do not check real documents. | Matching uses a revealed document number, not account identity; the demo states this limit. | Earlier research |
| idDocNo and nationalIdNo are both optional attributes, listed as "one of the two". | A real identity is not guaranteed to hold idDocNo; see the heir attribute decision. | [ID attributes reference](https://docs.concordium.com/en/mainnet/technical-reference/id-attributes-reference.html) |
| A credential's validity is stored as a year and month (`valid_to: YearMonth`, "the latest month and year where the credential is still valid"). | Validity is by month, not by day. | [concordium_base AttributeList](https://docs.rs/concordium_base/latest/concordium_base/id/types/struct.AttributeList.html) |

## Architecture

```mermaid
flowchart TB
  owner["Owner<br/>family map, sealed notes<br/>deposits CCD, checks in"]
  heir["Heir<br/>proves ID in Concordium ID<br/>needs no CCD"]
  exec["Executor agent<br/>CIS-8004 agent, owned by an identity-verified account<br/>AI guide, attests by proof"]
  sponsor["Sponsor service<br/>pays the owner's tx fees<br/>Balcon contract only"]
  subgraph testnet["Concordium testnet"]
    contract["balcon_estate contract<br/>holds CCD, pays attested heir"]
    anchors["register_data anchors every step:<br/>setup, check-in, claim, release"]
  end
  owner -- "x402 fee" --> exec
  owner -- "passkey login, device-key heartbeat" --> exec
  heir -- "approves ID proof, signs nothing" --> exec
  owner -- "wallet tx: setup, items, deposit, withdraw, key, checkIn" --> sponsor
  sponsor -- "owner tx, sponsored" --> contract
  sponsor -- "heartbeatCheckIn, sponsored" --> contract
  exec -- "attestClaim, release, fees from setup fee" --> contract
```

Money leaves the estate contract only for an attested heir. The owner pays the executor over x402, and Balcon earns fees over x402 and pays its own costs, including sponsoring: the attestClaim and release fees, so the heir pays nothing and signs nothing, and top-ups to the sponsor account from those earnings. Only the contract moves estate funds, and only to the heir the executor attested.

## Executor agent

The executor is an AI agent with one boundary it cannot cross: it never decides who gets paid. The contract and a deterministic proof check handle the money; the agent handles everything a human executor would do around it.

**What the agent does**

| Task | When | Output |
| --- | --- | --- |
| Liveness watch | Before the check-in deadline | Warnings in the owner dashboard as the deadline nears, and one heartbeat before the streak cap; Telegram reminders for owners who link it (the first one timed by the agent's remind-or-wait decision, from the owner's on-chain activity and past check-ins, each decision logged), and a Telegram message to linked heirs when claims open. No email and no backup-contact outreach on testnet (path to mainnet) |
| Handover plan | After on-chain release | Steps and a letter draft for each released item. The model (openai/gpt-oss-120b on Groq, Zero Data Retention on) gets only the item's kind and whether a note exists, and writes with placeholders; the droplet fills in the decrypted note, amount, payout account and release transaction locally. The first opening of each plan is logged with register_data |
| Paperwork drafts | After release | Letters to the bank or custodian and a note to whoever holds a key, ready for the heir to send |
| Heir guide | Until every item is collected | Answers the heir's questions and tracks each item from released to collected, each status change anchored with register_data |
| Opens claims | When a check-in deadline passes | Decides at each look whether to send openChallenge now or allow a short grace to an owner still active on-chain (at most a quarter of the interval, three days at most), then opens; the heir's button stays as a fallback; once per missed deadline; every decision logged |
| Pays its own way | Throughout | Earns fees over x402 and pays its own costs, including sponsoring: the attestClaim, release and anchor fees, and sponsor top-ups from its fee earnings when the sponsor runs below a set balance, within the daily cap and logged; never estate funds |

**Hard limits on the agent**

- The model has no tool that calls attestClaim, release or withdraw. attestClaim runs only from the deterministic proof-match code path.
- Sealed notes stay encrypted until the on-chain release event for that item. Note contents, heir names, document numbers, commitment inputs and account addresses are never sent to the model provider: the model writes wording from each item's kind and generic context, with placeholders the droplet fills locally. A test fails if any request body to Groq holds note text or commitment inputs.
- The model has no tools, and its input and output are treated as data: a closed input shape with no free text, a strict output schema, plain text only.
- Heir chat input is treated as untrusted: the agent's tools are read-only over released items plus drafting, so a prompt injection cannot move funds or reveal other items.
- Every agent action (reminder sent, plan issued, item status) is logged and hashed on-chain, so its conduct is auditable against its Agent Card.

**Record keeping.** Every proof request and proof check, every claim, decline, release and handover opening, and each day's head of the agent's hash-chained action log (heir chat answers, paperwork drafts, sponsor top-ups, claims the agent opened) are anchored on-chain. This supports the kind of record keeping [EU AI Act Article 12](https://ai-act-service-desk.ec.europa.eu/en/ai-act/article-12) (record-keeping) asks of high-risk AI systems: events recorded automatically over the system's lifetime, so what it did can be traced afterwards. The Agent Registry adds a route from the agent to its owner, a Concordium account, and every Concordium account traces back to an identity verified by an approved identity provider. This is not a claim that Balcon is a high-risk AI system or that it complies with the Act.

**Model.** Decided: `openai/gpt-oss-120b` on Groq, free tier with no card, Zero Data Retention on, so Groq keeps no prompts or answers.

## Brand and product design

The bar is a product a top-tier VC would fund: calm, precise and trustworthy like Mercury, Ramp and Stripe, with an identity people recognise before they see the logo. Inheritance is grief and relief, so the design feels quiet and certain, never flashy.

**Identity (options; Eddy picks)**

- **Core motif: the threshold.** A balcony is the edge between inside and outside, like the handover between generations. Decided: the brand is the loop mark and the wordmark "Balcon" in Instrument Serif; no arch, door or keyhole anywhere. Balcon comes from blanco, white, so the light theme is snow white. Favicon and app icon: decided 6 Dec, option (k) "the thread": an ink line that makes one round loop and carries on in brass, the brass tail clearly longer than the ink lead-in so it reads as passed on from left to right; the wordmark stays the main brand (docs/brand/option-k-thread.svg, served as apps/web/public/favicon.svg).
- **Palette:** near-black ink, snow white paper, and one accent, heirloom brass. Brass appears only where value moves (release, payout, the agent's badge), so colour carries meaning.
- **Type:** an editorial serif for headlines (Fraunces or Instrument Serif, both open licence) with a clean sans for UI and a mono for on-chain data (addresses, hashes, timestamps). Fonts bundled, not loaded from a CDN.
- **Mood references (thinking, not visuals):** A24 film atmosphere for restraint and silence, Saul Bass for bold shape storytelling.
- **Deliverables:** SVG logo mark and wordmark (light and dark), favicon, social card, and a DESIGN.md with tokens that the app, landing page and video all share.

**Inspiration sources (Eddy's list)**

mobbin.com for patterns (how Mercury, Ramp, Stripe and Wise design verification, approvals, audit trails and payouts), 21st.dev, magicui.design, reactbits.dev and uiverse.io for components and motion, inspora.design and designeer.xyz for brand mood. Copy patterns and thinking, never a product's visuals. Copy-paste component code into the repo and read it; no runtime UI dependencies that can change underneath us.

**Landing page (before, shift, after)**

1. **Hero.** Decided 6 Dec: "Everything you leave reaches the right person." with the subline on check-ins and Concordium ID, and a quiet line animation of the product (check-ins stop, the waiting period fills, a verified tick, one valuable moves to the heir). No treasure-hunt or map metaphor anywhere.
2. **The shift.** Balcon in one sentence and three steps.
3. **The after.** The heir's view: proof on a phone, CCD received with no wallet funding, and the agent's handover plan with drafted letters.
4. **Live proof strip** (where other sites put logos): contract address, executor's Agent Registry entry (registered and owned by an identity-verified Concordium account) and its Verified by Concordium badge, last on-chain anchor time, all read live from testnet.
5. **Why it is safe:** the owner always wins; the AI never decides who gets paid; nothing personal on-chain.
6. **For judges:** link to the judges' path.

One motion rule: motion explains something (the line being passed on, value moving, a check passing) or it goes. Respect prefers-reduced-motion. No invented stats, logos or testimonials.

**Dapp screens**

| Screen | User | What it must show |
| --- | --- | --- |
| Family map | Owner | Every item as a card: type, nominee (masked), sealed-note status, CCD held |
| Item editor and sealed note | Owner | Plain-language notes with a live warning if text looks like a seed phrase or key, blocking save |
| Heartbeat | Owner | Next check-in, one-tap check in, wallet check-in fallback, cancel |
| Claim | Heir | Concordium ID QR proof, nothing to sign, fees covered, clear status at each step |
| Handover plan | Heir | Per-item steps, drafted letters, chat with the agent, item status from released to collected |
| Agent ledger | Anyone | Every agent action with its on-chain anchor link, Agent Card hash check, badge status |

Every screen has empty, loading and error states, works at 360px wide, and supports light and dark themes.

**Mobile and desktop: two designed versions, one codebase**

Balcon ships a desktop version and a mobile version of the landing page, the dapp and /judges. Both are designed on purpose, not one squeezed into the other. The heir is most likely on a phone, often in a hard moment, so the mobile heir flow is the most important screen set in the product.

| Area | Desktop (1280px and up) | Mobile (360px to 430px) |
| --- | --- | --- |
| Navigation | Slim top bar, side rail inside the dapp | Bottom tab bar within thumb reach; back gestures work |
| Family map | Grid of item cards with a detail panel beside it | Single column of cards; detail opens as a bottom sheet with a drag handle |
| Item editor | Side panel, form and live preview side by side | Full-screen sheet, one field group per step, sticky save button above the keyboard |
| Heartbeat | Card with countdown and check-in button | Large one-tap check-in button as the screen's centre; countdown ring around the loop mark |
| Heir claim | QR code to scan with the Concordium ID app on the phone | Same-device deep link that opens the Concordium ID app directly, with a QR fallback; no QR scanning on the same phone |
| Handover plan | Item list on the left, steps and letters on the right | Stepper per item, swipe between items, letters open full screen with copy and share |
| Agent ledger | Dense table with anchor links and hash checks | Timeline of cards, tap to expand an anchor |
| /judges | Six steps side by side with live data | Six steps stacked, each collapsible, live data kept |

Concordium's Verify and Access docs describe the deep-link flow (Reown, formerly WalletConnect, plus a site association file that tells the phone the site and the ID App may talk). Confirm the exact setup from the [integration guide](https://docs.concordium.com/en/mainnet/docs/concordium-id/verify-and-access/integrate-verification-flow.html) before building, including whether the Reown project ID can be created free with no card.

**Buttery smooth: the performance and motion bar**

- **60 frames per second on a mid-range Android phone** (test on a Samsung Galaxy S10 class device, not only a desktop). Animate only transform and opacity; never animate layout properties.
- **Motion with meaning:** page and state transitions use shared-element motion (the card expands into the item view, the release check turns brass), spring physics instead of linear easing, and the View Transitions API where supported. Every animation is interruptible and finishes in about 200 to 350ms.
- **Touch first on mobile:** targets at least 44px, bottom sheets with momentum and snap points, swipe gestures with a visible alternative button, haptic-feeling press states (scale 0.98 on press), no hover-only actions.
- **No waiting without feedback:** skeletons shaped like the real content, optimistic UI for owner actions with rollback on failure, and a live step tracker for on-chain actions (signed, submitted, finalized) with the CCDExplorer link.
- **Web vitals targets:** LCP under 2.5s on 4G, INP under 200ms, CLS under 0.1. Fonts preloaded and subset, images sized, routes code-split, no layout shift when data arrives.
- **Accessibility holds at speed:** prefers-reduced-motion swaps motion for fades, focus states visible, colour contrast checked in DESIGN.md, screen reader labels on every control.
- **Installable on phones:** a web app manifest and icons so the owner can add Balcon to the home screen for one-tap check-ins.

**Where the motion and patterns come from (Eddy's inspiration list)**

- **mobbin.com:** mobile and desktop patterns from fintech apps (Mercury, Ramp, Wise, Revolut, Cash App) for bottom sheets, verification steps, payout confirmations and activity timelines. Study patterns, never copy visuals.
- **magicui.design and reactbits.dev:** number tickers for CCD amounts, animated beams for value moving from the estate to the heir, subtle text reveals for the landing hero.
- **21st.dev:** polished building blocks such as sheets, steppers, timelines and command menus, adapted to the Balcon tokens.
- **uiverse.io:** small interaction details: buttons, toggles, loaders and press states.
- **inspora.design and designeer.xyz:** brand mood for the loop mark, the brass accent and the landing page art direction.

Rules for using them: copy component code into the repo, read it, and restyle it with DESIGN.md tokens; no runtime UI dependency that can change underneath us; every borrowed effect must explain something (value moving, a check passing, a state changing) or it is removed.

**Done means (added to the completion bar)**

- Landing page, every dapp screen and /judges reviewed at 390px (phone) and 1440px (desktop), in light and dark, with screenshots of both in the PR.
- The heir flow completed end to end on a real Android phone using the same-device deep link.
- A performance trace on the phone shows no dropped frames during the main transitions, and Lighthouse mobile scores meet the vitals targets above.

## Judges' path and completion bar

A judge must see the whole story work on testnet in under 3 minutes without installing anything, and be able to check every claim on-chain.

**/judges page: "Judge it in 3 minutes"**

1. **A live demo estate** already funded on testnet, with short timers, showing its current state.
2. **The impostor:** a recorded claim with the wrong document number, refused, with the anchor link.
3. **The real heir:** a completed claim with the proof request anchor, attestation, challenge window and release, each step linked to CCDExplorer.
4. **The owner wins:** a second estate where a check-in during the challenge voided the claim, linked on-chain.
5. **The agent's record:** its Agent Registry entry, registered and owned by an identity-verified Concordium account, its Verified by Concordium badge, Agent Card hash matched live against the on-chain hash, and its action ledger.
6. **Try it yourself (optional):** a fresh estate in one click for judges who have the Concordium ID app with a testnet identity, with the exact steps.

Every number and status on the page is read live from testnet, not typed.

**Completion bar (all must be true before submitting)**

- [ ] Full flow passes as one scripted end-to-end run on testnet, recorded with transaction links
- [ ] All contract tests and backend tests pass in CI, plus the dash check and gitleaks
- [ ] Landing page, dapp and /judges open logged out on a clean browser, desktop and 360px phone
- [ ] Mobile and desktop versions both meet the "Buttery smooth" bar: 60fps on a mid-range Android phone, vitals targets met, heir flow done on a real phone via the same-device deep link
- [ ] Zero console errors, no dead links, no placeholder text, every state designed
- [ ] Always-on services (agent, sponsor) running off Eddy's PC with a health check
- [ ] README: what it is, judge in 3 minutes, architecture, Concordium components used, setup, honest limits, funding on mainnet (who funds what, today's CCD friction, stablecoin estates after Locks), path to production
- [ ] Video under 3:00, public; CCDExplorer link public; description names every Concordium component used
- [ ] A fresh-eyes review against the rubric and this list, by a reviewer that did not build it

## Contract spec

One Rust contract, `balcon_estate`, built with concordium-std 11.0 and tested with concordium-smart-contract-testing. The owner controls everything while alive. Funds go only to a heir the executor attested, and only after a challenge window. The executor can never receive estate funds.

**State**

| Field | Type | Purpose |
| --- | --- | --- |
| owner | AccountAddress | Only account that can deposit, edit, check in, cancel, withdraw |
| executor | AccountAddress | The registered agent's account; only account that can attest a claim |
| checkin_interval | Duration | Time allowed between check-ins (minutes on testnet for the demo) |
| challenge_period | Duration | Wait between attestation and release |
| last_checkin | Timestamp | Reset by every check-in |
| status | Active, Challenge{since}, Settled | Lifecycle state. Settled once every item is released; final |
| items | StateMap<ItemId, Item> | One entry per family item |
| heartbeat_key | Option<PublicKeyEd25519> | Device key allowed to send heartbeats; set or cleared by the owner's wallet |
| heartbeat_nonce | u64 | Next accepted heartbeat nonce; never reset, so signatures from an old key can never replay |
| heartbeat_streak | u32 | Heartbeats since the last wallet checkIn |
| max_heartbeat_streak | u32 | Heartbeats allowed in a row before a wallet checkIn is required; 1 to 12, demo uses 2 |

**Item:** `kind` (Ccd or OffChain), `amount` (CCD held, zero for off-chain), `nominee_commitment` (SHA-256 of a random 32-byte secret salt and the heir's document number, so no personal data on-chain; the salt is held only by the executor backend, because document numbers are guessable), `sealed_hash` (SHA-256 of the encrypted instructions), `attestation` (heir account, proof anchor hash, time) or none, `released` flag.

**Entrypoints**

| Entrypoint | Caller | Rule |
| --- | --- | --- |
| init | owner | Sets executor, both durations and max_heartbeat_streak (1 to 12); executor must differ from owner |
| addItem / updateItem | owner | Only while Active |
| editItems(Vec<ItemOp>) (payable) | owner (wallet) | Only while Active. Ops (Add{kind, nominee_commitment, sealed_hash, amount}, Update{id, nominee_commitment, sealed_hash}, Fund{id, amount}) apply in order and atomically: any failing op rejects the call and nothing changes. The attached CCD must equal the sum of every Add and Fund amount exactly (AmountMismatch; checked arithmetic). Add with an amount only for Ccd items (NotCcdItem); Fund and Update follow deposit and updateItem rules. MAX_ITEMS applies across the batch; empty batch rejected (EmptyBatch); at most MAX_BATCH_OPS = 64 ops (BatchTooLarge). Each op logs the event of its single-item entrypoint. Returns the ids created by Add ops, in order. Implemented with the same internal functions as addItem, updateItem and deposit |
| deposit (payable) | owner | Adds CCD to a Ccd item, only while Active |
| setHeartbeatKey(Option<PublicKeyEd25519>) | owner (wallet) | Any status except Settled. Sets or clears the heartbeat key; does not reset heartbeat_nonce; logs an event |
| heartbeatCheckIn({nonce, expiry, signature}) | anyone (the sponsor service submits it) | Rejects unless all hold: status Active; heartbeat_key set; not overdue (now <= last_checkin + checkin_interval, else CheckinOverdue, even while status is still Active); nonce equals heartbeat_nonce; slot time before expiry; heartbeat_streak below max_heartbeat_streak; signature verifies with the chain's ed25519 primitive over ASCII "balcon:heartbeat:v1" then contract index, subindex, nonce and expiry millis (each u64 LE). On success sets last_checkin to now, increments heartbeat_nonce and heartbeat_streak, logs HeartbeatCheckedIn{at, nonce, streak}. Never touches items, attestations, funds, the key or any setting |
| checkIn | owner | Allowed until Settled. Resets last_checkin and heartbeat_streak; in Challenge it returns status to Active and clears every unreleased attestation; released items stay released |
| openChallenge | anyone | Only when now > last_checkin + checkin_interval |
| attestClaim | executor | Only in Challenge; records heir account and proof anchor hash for one unreleased item; rejected if the item is already attested (only a check-in clears it); heir cannot be owner or executor |
| revokeAttestation | executor | Only in Challenge, item not released and attested; clears that item's attestation and logs AttestationRevoked{id, at}. Lets the executor withdraw its own mistake before release, in public. Revoke then a fresh attestClaim restarts the challenge window |
| release | anyone (in practice the executor, paying the fee) | Only when the item's attestation is older than challenge_period and status is still Challenge; pays amount to the attested heir (works for amount 0, so off-chain items release too), sets released; its event triggers decryption of that item's sealed notes. Settles the estate when every item is released |
| withdraw | owner | Only while Active; returns CCD from an item |
| view | anyone | Returns status and items without personal data, plus heartbeat_key, heartbeat_nonce, heartbeat_streak and max_heartbeat_streak so the agent can warn the owner one heartbeat before the cap |

Every state change logs an event, so CCDExplorer shows the whole history.

There is no setExecutor entrypoint. If the executor key is lost, the owner withdraws while Active and deploys a new estate.

**Invariants**

1. While Active, no CCD leaves the contract except through withdraw by the owner.
2. CCD for an item goes only to that item's attested heir, never to the executor.
3. A check-in by the owner before release always wins and voids pending attestations.
4. Total paid per item never exceeds what was deposited for it.
5. No name, document number or location is ever stored in contract state.

**Verifiable build and deploy**

CI builds the deploy module with `cargo concordium build --verifiable` and checks it with `cargo concordium verify-build` against its source archive. The repo is public, so at deploy the source archive is published as a GitHub release asset and its link is embedded in the module with `cargo concordium edit-build-info --source-link <url> --verify` before the module goes on-chain, so anyone can run `cargo concordium verify-build` against the deployed module. The exact commands are brought to Eddy for approval before deploy.

**Tests (must pass before deploy)**

- [x] Owner-only calls rejected for every other account
- [x] openChallenge rejected before the interval ends, accepted after
- [x] attestClaim rejected from non-executor and while Active
- [x] release rejected before challenge_period, pays the heir after
- [x] checkIn during Challenge voids attestations; later release fails
- [x] attestClaim naming the executor or owner as heir is rejected
- [x] Double release of one item fails
- [x] Withdraw blocked once Challenge starts
- [x] attestClaim on an already attested item is rejected
- [x] release of an off-chain item (amount 0) succeeds and logs the release event
- [x] checkIn after a partial release voids the rest, keeps released items released
- [x] Releasing the last item settles the estate; checkIn and every other change then fail
- [x] revokeAttestation by non-executor rejected; after release rejected
- [x] release after revoke fails; re-attest after revoke works and restarts the window
- [x] Contract balance always equals the sum of unreleased item amounts across deposit, withdraw and release sequences

**Batch edit tests**

- [x] A batch of Adds (Ccd and OffChain), Updates and Funds succeeds, and state and events match the same ops done one by one
- [x] Attached CCD above or below the sum is rejected; nothing changes
- [x] One bad op in the middle (unknown id, released item, OffChain with amount, zero Fund) rejects the whole batch; nothing changes
- [x] Empty batch rejected; non-owner rejected; rejected in Challenge and Settled
- [x] MAX_ITEMS enforced across a batch; MAX_BATCH_OPS enforced
- [x] Returned ids match the created items
- [x] Seeded balance invariant includes batches
- [x] Deliberate-break check: skipping the amount-sum check makes a test fail
- [x] A full batch fits: 64 funded Adds (64 inserts, 128 events, 4,740-byte parameter) used 17,846 NRG in the testing crate

**MAX_BATCH_OPS = 64, with sources:** concordium-smart-contract-engine 7.0.0 (the engine embedded in concordium-smart-contract-testing 5.0.0) caps each event at 512 bytes (`MAX_LOG_SIZE`, also stated in concordium-std 11.0.0 `Logger::log`); the 64-events-per-call cap (`MAX_NUM_LOGS`) applies only to protocol 4 and lower; parameters may be up to 65,535 bytes from protocol 5; each event costs 500 + 1000 per byte in interpreter energy. The block energy limit is a chain parameter (the engine's comments give 3,000,000 NRG); a full batch uses well under 1 percent of it.

**Heartbeat tests**

- [x] Valid heartbeat extends last_checkin; increments nonce and streak
- [x] Rejected in Challenge and in Settled; an open challenge stays open
- [x] Rejected after max_heartbeat_streak in a row; owner checkIn resets the streak and heartbeats work again
- [x] Replayed nonce rejected; nonce skipped ahead rejected
- [x] Expired signature rejected
- [x] Signature over a different contract index or subindex rejected
- [x] Signature by a cleared key rejected; signature by a replaced old key rejected
- [x] Tampered signature rejected
- [x] heartbeatCheckIn with no key set rejected
- [x] setHeartbeatKey from a non-owner rejected
- [x] Seeded balance invariant still holds with heartbeats mixed into the sequences
- [x] Deliberate-break check: removing the status check or the streak check makes a test fail
- [x] Heartbeat just before or at the deadline succeeds; just after the deadline is rejected (CheckinOverdue) while status is still Active
- [x] Bound: with a stolen key used at every opportunity, openChallenge succeeds no later than original deadline + max_heartbeat_streak * checkin_interval (+1 ms), for caps 1, 2, 5 and 12
- [x] Deliberate-break check: removing the overdue check makes a test fail
- [x] init rejects max_heartbeat_streak outside 1 to 12

The deliberate-break checks run in CI on every push (scripts/mutation_check.py): each removes one safety rule from a copy of the contract and the suite must fail.

**Heartbeat bound (stated in the tests and the README):** a stolen heartbeat key can delay heirs by at most max_heartbeat_streak times checkin_interval and can never move funds. Precisely: openChallenge succeeds no later than one millisecond after the original deadline plus max_heartbeat_streak times checkin_interval, because openChallenge needs slot time strictly after the deadline.

**Heartbeat errors:** HeartbeatNotSet, BadNonce, Expired, BadSignature, StreakCapReached, CheckinOverdue, InvalidStreakCap (init), and WrongStatus when not Active.

**Heartbeat decisions:** tests sign with a test-only dev-dependency `ed25519-dalek = "=2.2.0"` (already locked through concordium_base; not a contract dependency). heartbeatCheckIn rejects once the deadline has passed (CheckinOverdue); the owner's wallet checkIn keeps working after the deadline. view returns heartbeat_key as Option<PublicKeyEd25519>. The message has no network tag; keys are never reused across estates or networks.

**Backend rules (tested in the executor backend)**

- The heir address passed to attestClaim is the account that owns the credential behind the proof, derived from the verified presentation, never a field the claimant types. Test: a valid proof with a payout address belonging to someone else is refused.
- Proofs from expired credentials are rejected. Credential validity is stored by month.
- The commitment is SHA-256(salt, attribute tag, value): idDocNo by default, nationalIdNo when the owner only knows that one. The executor requests a reveal of the committed attribute.
- An heir's credential must be valid beyond the current month: the SDK treats a credential as expired from the start of its validTo month, and Balcon accepts that.
- The ID app is asked over the existing WalletConnect session with request_verifiable_presentation_v1 (no extra UI package). /idtest proves this path on a phone before anything depends on it.

**Nominee commitment (approved format)**

- Encoding: SHA-256 of ASCII `balcon:nominee:v1`, then each of salt (32 random bytes), attribute tag (ASCII, `idDocNo` or `nationalIdNo`) and value (UTF-8 of the normalised value), each as a u32 big-endian length followed by its bytes.
- Normalisation, applied identically to the owner's input and the revealed attribute: Unicode NFKC, then remove all whitespace (Unicode White_Space) and every hyphen or dash character (Unicode Dash, which includes U+002D, U+2010 to U+2015, U+2212, U+FE63 and U+FF0D, plus U+00AD soft hyphen), then uppercase. Nothing else is stripped. In code these characters are written as escapes.
- The owner UI shows the normalised value back for confirmation before the commitment is made.
- Fixed test vectors (input, normalised value, salt, expected hash) are in `spec/nominee-commitment-vectors.json`; the expected hashes were computed independently, and both the backend and web tests check every vector.

## Security model and honest limits

The executor agent is the one trusted party. Balcon limits what it can do and makes every action it takes public and attributable.

**Threats and controls**

| Threat | Control |
| --- | --- |
| Executor attests the wrong heir | Challenge period plus owner check-in voids it; the executor can revoke its own mistake in public before release; the executor cannot pay itself; the agent is registered and owned by an identity-verified Concordium account; every attestation is on-chain |
| Impostor heir | Must produce a Concordium ID proof revealing a document number that hashes to the owner's commitment; the request is anchored on-chain |
| Owner is alive but busy | Long default interval, reminders before the deadline, one-tap check-in, owner cancel at any point before release |
| Leak of sealed instructions | Sealed in the owner's browser to the executor's P-256 notes key (ECDH, HKDF-SHA256, AES-256-GCM with network, contract index, subindex and nominee commitment as additional data); only the SHA-256 goes on-chain. The droplet holds the notes key, so it can technically decrypt any note: opening only after on-chain release, for the attested heir, is enforced in code (see path to mainnet). The browser blocks notes that write out a seed phrase, key or password |
| Stolen heartbeat key | It can only extend the check-in: at most max_heartbeat_streak times checkin_interval of delay, never in Challenge, never moving funds or changing settings; the owner's wallet clears or replaces the key, and nonces never reset |
| Sponsor key abuse | Sponsor service signs only Balcon contract calls on the testnet contract address, with a per-account rate limit |
| Personal data on-chain | Only salted hashes and anchors on-chain; the revealed document number is checked in memory and not stored |
| Secrets in the repo | Keys only in server env vars; gitleaks runs in CI |

**Honest limits (stated in the README and the video)**

- The contract trusts the executor's off-chain proof check. It cannot verify the ZK proof itself.
- The contract trusts the agent to follow the owner's fallback when an heir declines, as it trusts it to check the proof. The fallback choice and each decline are anchored on-chain.
- Testnet identity providers do not check real documents, so the demo heir is a test identity.
- The estate holds CCD, not stablecoins, because contracts cannot hold PLTs. Protocol-Level Locks (mainnet 27 Jan 2027) are the path to stablecoin estates.
- Off-chain items are only as safe as the instructions the owner writes. For valuables held elsewhere, Balcon hands over what the heir needs to collect them, not the valuables themselves.
- If the owner loses their document details, the heir commitment must be redone while the owner is alive.
- The executor cannot be replaced on an existing estate; the owner withdraws and starts a new one.
- A stolen heartbeat key can delay heirs by at most max_heartbeat_streak times checkin_interval and can never move funds.
- Passkeys authenticate the dashboard only; Concordium does not verify P-256 signatures, so every chain action is signed by a wallet key or the heartbeat device key.


**Funding on mainnet (goes in the README and the path-to-production write-up)**

Only the owner ever funds a wallet, and only for value they choose to put on-chain. The heir, the judges and anyone checking the estate never fund anything. Every transaction fee is covered: the sponsor pays the owner's wallet transactions and heartbeats, and the executor pays attestClaim and release from the setup fee.

- **Who funds what:** the owner deposits the CCD they want to leave and pays the fees: a one-time setup fee of 1,000 CCD plus 500 CCD a year per owner account, paid together as 1,500 CCD the first time (about $5 at the time of writing), re-set as CCD moves. Mainnet charges in a stablecoin. Off-chain items (gold, silver, Bitcoin held elsewhere, stocks, property, documents) are never moved through Balcon, so leaving them needs no funding at all.
- **The friction today:** on mainnet the owner must buy CCD and move it into a Concordium wallet. Concordium's own DEX, Concordex, shut down in June 2026, so there is no on-chain venue to swap into CCD. This is real friction for a non-crypto family and the README says so plainly.
- **The answer:** once Protocol-Level Locks reach mainnet (27 Jan 2027), estates can hold protocol-level stablecoins such as EURQ instead of CCD. An owner who already holds stablecoins, or buys them through an on-ramp, funds the estate in money they understand rather than a niche token. This is the first milestone in the path to production.
- **Verify before writing it:** recheck the Locks mainnet date, the Concordex shutdown and EURQ's status against official Concordium sources, and cite them in the README. Do not name exchanges or on-ramps for CCD unless they are verified from official sources at the time of writing.

**Path to mainnet: salt custody and backup**

- **Today (testnet):** nominee salts exist only in the backend's SQLite database on the droplet. Losing them means no heir can ever match a commitment, so every estate's nominees would have to be re-committed while the owner is alive.
- **Nightly backup:** `deploy/backup.mjs`, run by `balcon-backup.timer`, takes an online SQLite snapshot, checks its integrity, encrypts it with AES-256-GCM under `BALCON_BACKUP_KEY` (an environment variable on the droplet, never in git) and writes it to `BALCON_BACKUP_DIR`, a location off the droplet that is still to be chosen. `deploy/restore-backup.mjs` decrypts a backup and refuses altered files or a wrong key. A copy of the key must be kept off the droplet.
- **Before mainnet:** choose the off-droplet backup location, rehearse a restore, keep the backup key in a separate custody from the droplet, and decide whether salts move to a hardware-backed key store or are split between custodians, so no single machine or person holds every salt.

**Path to mainnet: sealed-note key custody**

- **Today (testnet):** notes are sealed in the browser to the executor's P-256 notes key, `BALCON_NOTES_KEY`, an environment variable on the droplet. The droplet can technically decrypt every stored note; the rule that a note opens only after its item's on-chain release, for the attested heir, and only if the stored bytes match the on-chain sealed_hash, is enforced in code (`openReleasedNote`), not by cryptography. Demo notes are fake data only.
- **Before mainnet:** split the notes key between the executor and an independent custodian (for example a notary) so neither can open a note alone, or hold it in a hardware-backed key store that releases a note only against the on-chain release event; keep a copy of the key off the droplet in separate custody, like the backup key.

**Path to mainnet: pricing and professional executors**

- **Today (testnet):** 1,000 CCD once per owner account plus 500 CCD a year, paid together as 1,500 CCD the first time (about $5 at the time of writing), re-set as CCD moves.
- **Before mainnet:** charge both fees in a stablecoin. Professional executors (law firms, wealth managers) can run their own executor on the same contract for a licence fee; not in this build.

**Path to mainnet: liveness outreach**

- **Today (testnet):** liveness warnings show in the owner dashboard, and on Telegram for owners and heirs who link it.
- **Before mainnet:** verified Balcon accounts on WhatsApp, iMessage business messaging, email, SMS and social media, plus owner reminders at timed intervals with a spam cap, all built on the owner and heir connection made at setup; and outreach to a named backup contact before claims open.

## Milestones (UTC)

| When | Work |
| --- | --- |
| Dec 5 | Toolchain verified; contract and all tests passing |
| Next | Full end-to-end flow on testnet with plain screens: executor backend (proof request and match, attestClaim, anchors, sealed-note encryption), sponsor service, x402 setup and yearly fees, deploy, setup and end-to-end scripts for the droplet |
| Dec 8, 11:00 | Scope freeze: no new features after this |
| Dec 8, 13:00 to 21:00 | AI agent tasks, Agent Card, testnet registry registration, then design polish, /judges and landing page |
| Dec 9, 07:00 | Every screen polished, /judges and landing page done |
| Dec 9, 07:00 to 13:00 | Full testnet run recorded, CCDExplorer link, video assets |
| Dec 9, 18:00 | Target submit |
| Dec 9, 23:59 | Deadline |

## Submission package

Five public items are due by Wed 9 Dec, 23:59 UTC. Each one has an owner check before it is submitted.

| Item | Contents | Check |
| --- | --- | --- |
| Description | Problem, the one flow, Concordium components used (CIS-8004 agent registered and owned by an identity-verified Concordium account, with its Verified by Concordium badge, Concordium ID reveal proof, sponsored transactions, x402 in CCD, register_data anchors, Rust estate contract) | Every component named is visible in the demo |
| Public repo | `UEddy/Balcon`: contract, tests, executor backend, sponsor service, web app, README with setup and honest limits | Opens logged out; no secrets (gitleaks clean); no tool attribution; no dashes |
| Demo video (max 3:00) | Before: a family can't find the gold. Shift: Balcon. After: owner goes quiet, heir proves identity with no CCD, gets paid, receives the map. Made in Remotion with an ElevenLabs voiceover | Under 3:00, public link, opens logged out |
| CCDExplorer link | The testnet contract instance, showing deposit, challenge, attestation and release events | Opens logged out, shows the full run |
| Path to production | Mainnet registry 10082, real Concordium ID, salt custody and backup, sealed-note key custody, email and backup-contact outreach, stablecoin pricing and professional executor licences, the funding story (only the owner funds; CCD friction today; stablecoin estates such as EURQ once Locks reach mainnet 27 Jan 2027), executor fee model, partner route via notaries and diaspora banking apps | Every claim has a date or a source |

## Login and signing (decided)

1. **The heir signs nothing.** The heir approves the proof request in the Concordium ID app. The executor checks the proof off-chain, submits attestClaim, and after the challenge period submits release. The executor pays these fees from the owner's setup fee. The payout goes to the account behind the verified proof, never an address the claimant types.
2. **The owner logs into the dashboard with a passkey (WebAuthn).** The passkey only authenticates the dashboard session. It never signs a chain transaction, because Concordium accounts and contracts do not verify passkey (P-256) signatures.
3. **The owner's wallet is needed only for:** creating the estate, adding or editing items (one editItems call for any number of changes), deposit, withdraw, setting or clearing the heartbeat key, and the wallet checkIn (required to cancel an open challenge and to reset the heartbeat streak). Sponsored transactions pay the owner's fees for these.
4. **Routine check-ins are one-tap heartbeats** signed by the device key after passkey login, as in the heartbeat spec.
5. **Owner setup is three wallet moments, then none:** (1) pay the setup fee and the first year in one transfer; with the browser wallet the transfer's memo also links the passkey (the mobile wallet cannot send a memo over WalletConnect, so mobile owners sign one wallet message instead); (2) create the estate, which also sets this device's heartbeat key in the same signature; (3) one editItems with all the owner's valuables and their CCD. The dashboard builds the full list first and only then asks the wallet to sign. After that: passkey login and one-tap check-ins. All user-facing text says "valuables", never "estate" or "family map".
6. **A lapsed year pauses only edits:** sponsored editItems, addItem, updateItem and deposit, new estates, and new heir or note uploads wait for renewal. Check-ins (wallet or one-tap), withdraw, heir claims, attest and release never read the year; tests prove each still works for a lapsed owner.

**Heartbeat key in the browser (frontend rule):** the heartbeat key is generated with WebCrypto Ed25519 using extractable: false, stored in IndexedDB, and used only after passkey login. If the browser lacks WebCrypto Ed25519 (for example Samsung Internet), fall back to wallet checkIn. Never use a JS polyfill that stores a raw private key. The server never holds a heartbeat private key. The frontend generates a new heartbeat key for every estate and never reuses one across estates or networks; IndexedDB stores it keyed by network plus contract index and subindex. (The signed message carries no network tag, so a key must never serve two estates.)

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

- [x] **Executor payments.** Decided: x402 setup fee plus yearly fee (Dec 6). The owner pays 1,000 CCD once per account plus 500 CCD a year over x402 to the executor's agentWallet, the first payment being one transfer of both (1,500 CCD); the backend keeps paid-until per owner account and renewal adds a year from the later of now or paid-until. The executor uses that balance to pay the attestClaim and release fees, so the heir pays nothing and signs nothing. The agent then both gets paid and pays on its own, and the contract invariant (executor never takes estate funds) stays intact. Alternative: a capped fee taken from the estate at release, which breaks that invariant.
- [x] **Heir attribute.** Decided: idDocNo by default, nationalIdNo when the owner only knows that one. The docs list them as "one of the two", so the commitment binds the attribute tag and its value.
- [x] **Demo timings.** Decided: 3 minute check-in interval and 2 minute challenge period, so the full run fits in one take.
- [x] **Hosting.** Decided: a droplet with 512 MB RAM. No heavy build steps on it; artifacts are built in CI.
- [x] **AI model.** Decided: Groq `openai/gpt-oss-120b` with Zero Data Retention on; free tier with no card. Without a key, fixed templates answer.
- [x] **Brand.** Decided: the loop mark and the wordmark, no arch and no keyhole; ink, snow white paper and heirloom brass (files and hex values in docs/brand/kit); Instrument Serif headlines, Geist for UI, Geist Mono for on-chain data. Licences checked before bundling.
- [x] **Heartbeat.** Decided: a heartbeat public key, not a heartbeat account; device-signed heartbeats extend the check-in, capped at max_heartbeat_streak in a row before a wallet checkIn; see the contract spec.
- [x] **Contract gaps.** Decided: check-in allowed until Settled, voiding unreleased attestations; re-attesting an attested item is rejected; the executor can revoke its own attestation before release; no setExecutor.
