# The contract and the heir commitment

One Rust contract, `balcon_estate` (`contracts/balcon_estate`), built with concordium-std 11.0 and tested with concordium-smart-contract-testing. The owner controls everything while alive. Each valuable goes only to an heir the executor attested, and only after the waiting period. The executor can never receive the valuables' funds. The current module and how to check it are in the README, under Verify the contract.

## State

| Field | Type | Purpose |
| --- | --- | --- |
| owner | AccountAddress | Only account that can deposit, edit, check in, withdraw and change the executors |
| executor | AccountAddress | The registered agent's account; only account that can attest a claim |
| backup_executor | Option<AccountAddress> | Who may take the executor's place if it goes quiet while claims are open; set by the owner |
| executor_seen | Timestamp | The executor's last sign of life while claims are open: a ping, an attestation or a revocation |
| checkin_interval | Duration | Time allowed between check-ins (minutes on testnet for the demo) |
| challenge_period | Duration | The waiting period between attestation and release |
| last_checkin | Timestamp | Reset by every check-in |
| status | Active, Challenge{since}, Settled | Lifecycle. Challenge means claims are open. Settled once every valuable is released; final |
| items | StateMap<ItemId, Item> | One entry per valuable, at most 64 |
| heartbeat_key | Option<PublicKeyEd25519> | Device key allowed to send one-tap check-ins; set at creation or by the owner's wallet |
| heartbeat_nonce | u64 | Next accepted one-tap nonce; never reset, so signatures from an old key can never replay |
| heartbeat_streak | u32 | One-tap check-ins since the last wallet check-in |
| max_heartbeat_streak | u32 | One-tap check-ins allowed in a row before a wallet check-in is required; 1 to 12, the demo uses 2 |

**Item:** `kind` (Ccd or OffChain, for a valuable held elsewhere), `amount` (CCD held, zero for OffChain), `nominee_commitment` (the heir commitment below, so no personal data on-chain), `sealed_hash` (SHA-256 of the sealed note), `attestation` (heir account, proof anchor hash, time) or none, `released` flag.

## Entrypoints

| Entrypoint | Caller | Rule |
| --- | --- | --- |
| init | owner | Sets the executor, both durations, max_heartbeat_streak (1 to 12) and optionally the one-tap key, so setup is one signature; the executor must differ from the owner |
| addItem / updateItem | owner | Only while Active |
| editItems(Vec<ItemOp>) (payable) | owner (wallet) | Only while Active. Ops (Add, Update, Fund) apply in order and atomically: any failing op rejects the call and nothing changes. The attached CCD must equal the sum of every Add and Fund amount exactly (AmountMismatch). Add with an amount only for Ccd items (NotCcdItem). Empty batch rejected (EmptyBatch); at most 64 ops (BatchTooLarge). Each op logs the event of its single-item entrypoint and the call returns the new ids in order |
| deposit (payable) | owner | Adds CCD to a Ccd item, only while Active |
| withdraw | owner | Only while Active; returns CCD from an item |
| setHeartbeatKey(Option<PublicKeyEd25519>) | owner (wallet) | Any status except Settled. Sets or clears the one-tap key; does not reset heartbeat_nonce |
| heartbeatCheckIn({nonce, expiry, signature}) | anyone (Balcon's sponsor submits it) | Rejected unless the status is Active, a key is set, the deadline has not passed (CheckinOverdue), the nonce is the next one, the signature has not expired, the streak is below the cap, and the signature verifies over ASCII `balcon:heartbeat:v1` then contract index, subindex, nonce and expiry millis (each u64 LE). Moves last_checkin to now; never touches items, attestations, funds, the key or any setting |
| checkIn | owner | Allowed until Settled. Resets last_checkin and the streak; while claims are open it returns to Active and clears every unreleased attestation; released items stay released |
| openChallenge | anyone | Only once now is past last_checkin + checkin_interval. Balcon's agent calls it, and so can any heir from their page |
| attestClaim | executor | Only while claims are open; records the heir account and proof anchor hash for one unreleased item; rejected if already attested; the heir cannot be the owner or the executor |
| revokeAttestation | executor | Only while claims are open, before release; clears that item's attestation in public, so the executor can withdraw its own mistake. A fresh attestation restarts the waiting period |
| release | anyone (in practice the executor, paying the fee) | Only when the item's attestation is older than the waiting period and claims are still open; pays the amount to the attested heir (works for amount 0, so valuables held elsewhere release too). Settles the contract when every item is released |
| setExecutors({executor, backup_executor}) | owner | Only while Active. Replaces the executor and sets or clears the backup; neither may be the owner, and the backup is not the executor |
| executorPing | executor | Only while claims are open; shows the executor is alive, so its backup cannot take over while it is only waiting for slow heirs |
| takeOver | backup executor | Only while claims are open, and only four waiting periods after the later of the opening and the executor's last sign of life (TakeOverTooEarly). The backup becomes the executor; attestations already made stay and still wait out their own period |
| view | anyone | Status and items without personal data, the one-tap key, nonce, streak and cap, the backup executor and its last sign of life |

Every state change logs an event, so the explorer shows the whole history.

## Invariants

1. While Active, no CCD leaves the contract except through withdraw by the owner.
2. CCD for an item goes only to that item's attested heir, never to the executor or the owner.
3. A check-in by the owner before release always wins and voids pending attestations, whoever made them.
4. Total paid per item never exceeds what was deposited for it.
5. No name, document number or location is ever stored in contract state.

The contract balance always equals the sum of the amounts of unreleased items.

## One-tap check-in bound

A stolen one-tap key can delay heirs by at most max_heartbeat_streak times checkin_interval and can never move funds. Precisely: openChallenge succeeds no later than one millisecond after the original deadline plus max_heartbeat_streak times checkin_interval, because openChallenge needs slot time strictly after the deadline. The owner's wallet checkIn keeps working after the deadline; one-tap check-ins do not.

## Batch size

MAX_BATCH_OPS = 64. concordium-smart-contract-engine 7.0.0 (the engine in concordium-smart-contract-testing 5.0.0) caps each event at 512 bytes (`MAX_LOG_SIZE`, also stated in concordium-std 11.0.0 `Logger::log`); the 64-events-per-call cap applies only to protocol 4 and lower; parameters may be up to 65,535 bytes from protocol 5. A full batch of 64 funded Adds (64 inserts, 128 events, a 4,740-byte parameter) used 17,846 NRG in the testing crate, well under 1 percent of a block.

## Tests

`contracts/balcon_estate/tests/tests.rs` covers every entrypoint's caller and status rules, the waiting period, check-ins that void claims, partial and full release, revocation, batch atomicity and amounts, every one-tap check-in rule (replay, expiry, wrong contract, cleared or replaced key, tampered signature, streak cap, deadline), the stolen-key bound for caps 1, 2, 5 and 12, executor replacement, ping and takeover, and a seeded invariant that the balance always equals the unreleased amounts. Deliberate-break checks run in CI on every push (`scripts/mutation_check.py`): each removes one safety rule from a copy of the contract and the suite must fail.

## Verifiable build

CI builds the module with `cargo concordium build --verifiable` and checks it with `cargo concordium verify-build` against its source archive. At deploy the source archive is published as a GitHub release asset and its link is embedded in the module with `cargo concordium edit-build-info --source-link <url> --verify`, so anyone can run `cargo concordium verify-build` against the deployed module.

## Backend rules

- The heir account passed to attestClaim is the account that owns the credential behind the proof, taken from the verified presentation, never a field the claimant types. A valid proof with a payout account belonging to someone else is refused.
- Proofs from expired credentials are refused. The SDK treats a credential as expired from the start of its expiry month, and Balcon accepts that.
- The heir proves with the Concordium Wallet app over WalletConnect (`docs/concordium-wallet.md`). The executor asks for a reveal of the committed attribute only.

## Heir commitment

The commitment is SHA-256(salt, attribute tag, value): `idDocNo` by default, `nationalIdNo` when the owner only knows that one. The salt is a random 32 bytes held only by the executor backend, because document numbers are guessable.

- **Encoding:** SHA-256 of ASCII `balcon:nominee:v1`, then each of salt (32 bytes), attribute tag (ASCII, `idDocNo` or `nationalIdNo`) and value (UTF-8 of the normalised value), each as a u32 big-endian length followed by its bytes.
- **Normalisation,** applied identically to the owner's input and the revealed attribute: Unicode NFKC, then remove all whitespace (Unicode White_Space) and every hyphen or dash character (Unicode Dash, which includes U+002D, U+2010 to U+2015, U+2212, U+FE63 and U+FF0D, plus U+00AD soft hyphen), then uppercase. Nothing else is stripped. In code these characters are written as escapes.
- The owner screen shows the normalised value back for confirmation before the commitment is made.
- Fixed test vectors (input, normalised value, salt, expected hash) are in `spec/nominee-commitment-vectors.json`; the expected hashes were computed independently, and both the backend and web tests check every vector.
- If the owner loses their heir's document details, the commitment must be redone while the owner is alive.
