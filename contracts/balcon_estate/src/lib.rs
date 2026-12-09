//! # balcon_estate
//!
//! Holds CCD for a family estate. The owner controls everything while alive.
//! If the owner stops checking in, anyone may open a challenge. The executor
//! may then attest a heir for an item, and once the challenge period has
//! passed since that attestation, the item is released to the attested heir.
//! A check-in by the owner at any time before the estate settles voids every
//! unreleased attestation and returns the estate to Active.
//!
//! Invariants:
//! 1. While Active, no CCD leaves the contract except through `withdraw` by
//!    the owner.
//! 2. CCD for an item goes only to that item's attested heir, never to the
//!    executor or the owner.
//! 3. A check-in by the owner before release always wins and voids pending
//!    attestations.
//! 4. Total paid per item never exceeds what was deposited for it.
//! 5. No name, document number or location is stored: only hashes.
//!
//! The contract balance always equals the sum of the amounts of unreleased
//! items.
//!
//! Heartbeats: the owner may register a device public key. A heartbeat signed
//! by that key extends the check-in while the estate is Active and on time,
//! at most `max_heartbeat_streak` times in a row before a wallet `checkIn` is
//! required. A stolen heartbeat key can therefore delay heirs by at most
//! `max_heartbeat_streak * checkin_interval` and can never move funds.
//!
//! Executor recovery: while Active the owner may replace the executor and
//! name a backup executor (`setExecutors`), for example a notary. While claims
//! are open the executor shows it is alive with `executorPing` (and with every
//! attestation or revocation). If it has shown nothing for `TAKEOVER_PERIODS`
//! challenge periods (its key lost, or the service gone), the backup may take
//! its place (`takeOver`), so valuables are never locked for want of an
//! executor, and a slow heir alone never lets the backup in. The owner's check-in still voids every unreleased attestation,
//! whoever made it.

#![no_std]

use concordium_std::*;

/// Identifier of an item, assigned by the contract.
pub type ItemId = u32;

/// Maximum number of items per estate, so a check-in can always clear every
/// attestation within the energy limit.
pub const MAX_ITEMS: u32 = 64;

/// Maximum number of operations in one `editItems` call.
pub const MAX_BATCH_OPS: u32 = 64;

/// Allowed range for `max_heartbeat_streak`.
pub const MIN_HEARTBEAT_STREAK: u32 = 1;
pub const MAX_HEARTBEAT_STREAK: u32 = 12;

/// Challenge periods without a sign of life from the executor before the
/// backup executor may take over.
pub const TAKEOVER_PERIODS: u64 = 4;

/// Domain prefix of the signed heartbeat message.
pub const HEARTBEAT_DOMAIN: &[u8] = b"balcon:heartbeat:v1";

/// What an item is.
#[derive(Serialize, SchemaType, Clone, Copy, PartialEq, Eq, Debug)]
pub enum ItemKind {
    /// CCD held by this contract and paid out by it.
    Ccd,
    /// Anything held elsewhere. The contract records only hashes; release
    /// signals that the sealed instructions may be decrypted for the heir.
    OffChain,
}

/// Lifecycle state of the estate.
#[derive(Serialize, SchemaType, Clone, Copy, PartialEq, Eq, Debug)]
pub enum Status {
    /// The owner is checking in. Only the owner can change anything.
    Active,
    /// A check-in was missed. The executor may attest heirs.
    Challenge {
        /// When the challenge was opened.
        since: Timestamp,
    },
    /// Every item has been released. Final.
    Settled,
}

/// The executor's record that a heir proved their identity for an item.
#[derive(Serialize, SchemaType, Clone, Copy, PartialEq, Eq, Debug)]
pub struct Attestation {
    /// Account that receives the item. Derived by the executor backend from
    /// the verified presentation, never typed by the claimant.
    pub heir:         AccountAddress,
    /// Hash of the anchored proof request.
    pub proof_anchor: HashSha2256,
    /// When the attestation was recorded.
    pub at:           Timestamp,
}

/// One family item.
#[derive(Serialize, SchemaType, Clone, Copy, PartialEq, Eq, Debug)]
pub struct Item {
    pub kind:               ItemKind,
    /// CCD held for this item. Zero for off-chain items. After release it
    /// records what was paid.
    pub amount:             Amount,
    /// SHA-256 of a secret salt, the attribute tag and the heir's document
    /// number. The salt is held only by the executor backend.
    pub nominee_commitment: HashSha2256,
    /// SHA-256 of the encrypted instructions.
    pub sealed_hash:        HashSha2256,
    pub attestation:        Option<Attestation>,
    pub released:           bool,
}

/// Contract state.
#[derive(Serial, DeserialWithState)]
#[concordium(state_parameter = "S")]
pub struct State<S = StateApi> {
    pub owner:            AccountAddress,
    pub executor:         AccountAddress,
    pub checkin_interval: Duration,
    pub challenge_period: Duration,
    pub last_checkin:     Timestamp,
    pub status:           Status,
    pub next_item_id:     ItemId,
    pub item_count:       u32,
    pub items:            StateMap<ItemId, Item, S>,
    /// Device key allowed to send heartbeats. Set or cleared by the owner.
    pub heartbeat_key:    Option<PublicKeyEd25519>,
    /// Next accepted heartbeat nonce. Never reset, so signatures made for an
    /// old key can never be replayed.
    pub heartbeat_nonce:  u64,
    /// Heartbeats since the last wallet check-in.
    pub heartbeat_streak: u32,
    /// Heartbeats allowed in a row before a wallet check-in is required.
    pub max_heartbeat_streak: u32,
    /// Who may take over from the executor if it stops acting while claims
    /// are open. Set by the owner with `setExecutors`.
    pub backup_executor: Option<AccountAddress>,
    /// The executor's last sign of life while claims are open: `executorPing`,
    /// an attestation or a revocation.
    pub executor_seen: Timestamp,
}

/// Parameter for `setExecutors`.
#[derive(Serialize, SchemaType, Clone, Debug)]
pub struct ExecutorsParams {
    pub executor:        AccountAddress,
    pub backup_executor: Option<AccountAddress>,
}

/// Parameter for `init`.
#[derive(Serialize, SchemaType, Clone, Debug)]
pub struct InitParams {
    pub executor:             AccountAddress,
    pub checkin_interval:     Duration,
    pub challenge_period:     Duration,
    pub max_heartbeat_streak: u32,
    /// Device key for one-tap heartbeats, set at creation so the owner's
    /// wallet need not sign a separate setHeartbeatKey.
    pub heartbeat_key:        Option<PublicKeyEd25519>,
}

/// Parameter for `heartbeatCheckIn`.
#[derive(Serialize, SchemaType, Clone, Debug)]
pub struct HeartbeatParams {
    pub nonce:     u64,
    pub expiry:    Timestamp,
    pub signature: SignatureEd25519,
}

/// Parameter for `addItem`.
#[derive(Serialize, SchemaType, Clone, Debug)]
pub struct AddItemParams {
    pub kind:               ItemKind,
    pub nominee_commitment: HashSha2256,
    pub sealed_hash:        HashSha2256,
}

/// Parameter for `updateItem`. The kind of an item is fixed.
#[derive(Serialize, SchemaType, Clone, Debug)]
pub struct UpdateItemParams {
    pub id:                 ItemId,
    pub nominee_commitment: HashSha2256,
    pub sealed_hash:        HashSha2256,
}

/// One operation in an `editItems` batch.
#[derive(Serialize, SchemaType, Clone, Debug, PartialEq, Eq)]
pub enum ItemOp {
    /// Same rules as `addItem`, plus an optional amount for a CCD item.
    Add {
        kind:               ItemKind,
        nominee_commitment: HashSha2256,
        sealed_hash:        HashSha2256,
        amount:             Amount,
    },
    /// Same rules as `updateItem`.
    Update {
        id:                 ItemId,
        nominee_commitment: HashSha2256,
        sealed_hash:        HashSha2256,
    },
    /// Same rules as `deposit`.
    Fund {
        id:     ItemId,
        amount: Amount,
    },
}

/// Parameter for `withdraw`.
#[derive(Serialize, SchemaType, Clone, Debug)]
pub struct WithdrawParams {
    pub id:     ItemId,
    pub amount: Amount,
}

/// Parameter for `attestClaim`.
#[derive(Serialize, SchemaType, Clone, Debug)]
pub struct AttestParams {
    pub id:           ItemId,
    pub heir:         AccountAddress,
    pub proof_anchor: HashSha2256,
}

/// Return value of `view`. Hashes only, no personal data.
#[derive(Serialize, SchemaType, Clone, Debug, PartialEq, Eq)]
pub struct ViewState {
    pub owner:            AccountAddress,
    pub executor:         AccountAddress,
    pub checkin_interval: Duration,
    pub challenge_period: Duration,
    pub last_checkin:     Timestamp,
    pub status:           Status,
    pub items:            Vec<(ItemId, Item)>,
    pub heartbeat_key:    Option<PublicKeyEd25519>,
    pub heartbeat_nonce:  u64,
    pub heartbeat_streak: u32,
    pub max_heartbeat_streak: u32,
    pub backup_executor: Option<AccountAddress>,
    pub executor_seen: Timestamp,
}

/// Every state change logs one of these, so the explorer shows the whole
/// history.
#[derive(Serialize, SchemaType, Clone, Debug, PartialEq, Eq)]
pub enum Event {
    ItemAdded {
        id:   ItemId,
        kind: ItemKind,
    },
    ItemUpdated {
        id: ItemId,
    },
    Deposited {
        id:     ItemId,
        amount: Amount,
    },
    Withdrawn {
        id:     ItemId,
        amount: Amount,
    },
    CheckedIn {
        at:     Timestamp,
        voided: u32,
    },
    ChallengeOpened {
        at: Timestamp,
    },
    ClaimAttested {
        id:           ItemId,
        heir:         AccountAddress,
        proof_anchor: HashSha2256,
        at:           Timestamp,
    },
    AttestationRevoked {
        id: ItemId,
        at: Timestamp,
    },
    Released {
        id:     ItemId,
        heir:   AccountAddress,
        amount: Amount,
        at:     Timestamp,
    },
    Settled {
        at: Timestamp,
    },
    HeartbeatKeySet {
        key: Option<PublicKeyEd25519>,
    },
    HeartbeatCheckedIn {
        at:     Timestamp,
        nonce:  u64,
        streak: u32,
    },
    ExecutorsSet {
        executor:        AccountAddress,
        backup_executor: Option<AccountAddress>,
    },
    ExecutorTakenOver {
        executor: AccountAddress,
        at:       Timestamp,
    },
    ExecutorPinged {
        at: Timestamp,
    },
}

/// Errors the contract can return.
#[derive(Debug, PartialEq, Eq, Reject, Serialize, SchemaType)]
pub enum Error {
    #[from(ParseError)]
    ParseParams,
    LogFull,
    LogMalformed,
    NotOwner,
    NotExecutor,
    WrongStatus,
    IntervalNotElapsed,
    ChallengeNotElapsed,
    ItemNotFound,
    NotCcdItem,
    AlreadyAttested,
    NotAttested,
    AlreadyReleased,
    InvalidHeir,
    ExecutorIsOwner,
    InvalidDuration,
    ZeroAmount,
    InsufficientFunds,
    TooManyItems,
    TransferFailed,
    Overflow,
    InvalidStreakCap,
    HeartbeatNotSet,
    BadNonce,
    Expired,
    BadSignature,
    StreakCapReached,
    CheckinOverdue,
    EmptyBatch,
    BatchTooLarge,
    AmountMismatch,
    NotBackupExecutor,
    TakeOverTooEarly,
    InvalidExecutor,
}

impl From<LogError> for Error {
    fn from(e: LogError) -> Self {
        match e {
            LogError::Full => Error::LogFull,
            LogError::Malformed => Error::LogMalformed,
        }
    }
}

impl From<TransferError> for Error {
    fn from(_: TransferError) -> Self { Error::TransferFailed }
}

fn ensure_owner(ctx: &ReceiveContext, state: &State) -> Result<(), Error> {
    ensure!(ctx.sender().matches_account(&state.owner), Error::NotOwner);
    Ok(())
}

fn ensure_executor(ctx: &ReceiveContext, state: &State) -> Result<(), Error> {
    ensure!(ctx.sender().matches_account(&state.executor), Error::NotExecutor);
    Ok(())
}

fn ensure_active(state: &State) -> Result<(), Error> {
    ensure!(state.status == Status::Active, Error::WrongStatus);
    Ok(())
}

fn ensure_challenge(state: &State) -> Result<(), Error> {
    ensure!(matches!(state.status, Status::Challenge { .. }), Error::WrongStatus);
    Ok(())
}

/// Creates an estate. The sender becomes the owner. An optional heartbeat key
/// is set in the same call and logged as `HeartbeatKeySet`.
#[init(
    contract = "balcon_estate",
    parameter = "InitParams",
    event = "Event",
    error = "Error",
    enable_logger
)]
fn init(
    ctx: &InitContext,
    state_builder: &mut StateBuilder,
    logger: &mut Logger,
) -> Result<State, Error> {
    let params: InitParams = ctx.parameter_cursor().get()?;
    let owner = ctx.init_origin();
    ensure!(params.executor != owner, Error::ExecutorIsOwner);
    ensure!(params.checkin_interval.millis() > 0, Error::InvalidDuration);
    ensure!(params.challenge_period.millis() > 0, Error::InvalidDuration);
    ensure!(
        (MIN_HEARTBEAT_STREAK..=MAX_HEARTBEAT_STREAK).contains(&params.max_heartbeat_streak),
        Error::InvalidStreakCap
    );
    if params.heartbeat_key.is_some() {
        logger.log(&Event::HeartbeatKeySet {
            key: params.heartbeat_key,
        })?;
    }
    Ok(State {
        owner,
        executor: params.executor,
        checkin_interval: params.checkin_interval,
        challenge_period: params.challenge_period,
        last_checkin: ctx.metadata().slot_time(),
        status: Status::Active,
        next_item_id: 0,
        item_count: 0,
        items: state_builder.new_map(),
        heartbeat_key: params.heartbeat_key,
        heartbeat_nonce: 0,
        heartbeat_streak: 0,
        max_heartbeat_streak: params.max_heartbeat_streak,
        backup_executor: None,
        executor_seen: ctx.metadata().slot_time(),
    })
}

// Shared item rules. The single-item entrypoints and `editItems` all call
// these, so the rules cannot drift. Callers check owner and Active first.

/// Adds an item and logs `ItemAdded`.
fn apply_add(
    state: &mut State,
    kind: ItemKind,
    nominee_commitment: HashSha2256,
    sealed_hash: HashSha2256,
    logger: &mut Logger,
) -> Result<ItemId, Error> {
    ensure!(state.item_count < MAX_ITEMS, Error::TooManyItems);
    let id = state.next_item_id;
    state.next_item_id = id.checked_add(1).ok_or(Error::Overflow)?;
    state.item_count += 1;
    let _ = state.items.insert(id, Item {
        kind,
        amount: Amount::zero(),
        nominee_commitment,
        sealed_hash,
        attestation: None,
        released: false,
    });
    logger.log(&Event::ItemAdded {
        id,
        kind,
    })?;
    Ok(id)
}

/// Replaces an item's hashes and logs `ItemUpdated`. The kind is fixed.
fn apply_update(
    state: &mut State,
    id: ItemId,
    nominee_commitment: HashSha2256,
    sealed_hash: HashSha2256,
    logger: &mut Logger,
) -> Result<(), Error> {
    let mut item = state.items.get_mut(&id).ok_or(Error::ItemNotFound)?;
    ensure!(!item.released, Error::AlreadyReleased);
    item.nominee_commitment = nominee_commitment;
    item.sealed_hash = sealed_hash;
    drop(item);
    logger.log(&Event::ItemUpdated {
        id,
    })?;
    Ok(())
}

/// Adds CCD to an unreleased CCD item and logs `Deposited`. The caller is
/// responsible for the CCD actually being attached to the call.
fn apply_fund(
    state: &mut State,
    id: ItemId,
    amount: Amount,
    logger: &mut Logger,
) -> Result<(), Error> {
    ensure!(amount > Amount::zero(), Error::ZeroAmount);
    let mut item = state.items.get_mut(&id).ok_or(Error::ItemNotFound)?;
    ensure!(item.kind == ItemKind::Ccd, Error::NotCcdItem);
    ensure!(!item.released, Error::AlreadyReleased);
    item.amount = item.amount.checked_add(amount).ok_or(Error::Overflow)?;
    drop(item);
    logger.log(&Event::Deposited {
        id,
        amount,
    })?;
    Ok(())
}

/// Adds an item. Owner only, while Active.
#[receive(
    contract = "balcon_estate",
    name = "addItem",
    parameter = "AddItemParams",
    return_value = "ItemId",
    error = "Error",
    mutable,
    enable_logger
)]
fn add_item(
    ctx: &ReceiveContext,
    host: &mut Host<State>,
    logger: &mut Logger,
) -> Result<ItemId, Error> {
    let params: AddItemParams = ctx.parameter_cursor().get()?;
    let state = host.state_mut();
    ensure_owner(ctx, state)?;
    ensure_active(state)?;
    apply_add(state, params.kind, params.nominee_commitment, params.sealed_hash, logger)
}

/// Replaces an item's nominee commitment and sealed hash. Owner only, while
/// Active.
#[receive(
    contract = "balcon_estate",
    name = "updateItem",
    parameter = "UpdateItemParams",
    error = "Error",
    mutable,
    enable_logger
)]
fn update_item(
    ctx: &ReceiveContext,
    host: &mut Host<State>,
    logger: &mut Logger,
) -> Result<(), Error> {
    let params: UpdateItemParams = ctx.parameter_cursor().get()?;
    let state = host.state_mut();
    ensure_owner(ctx, state)?;
    ensure_active(state)?;
    apply_update(state, params.id, params.nominee_commitment, params.sealed_hash, logger)
}

/// Adds the attached CCD to a CCD item. Owner only, while Active.
#[receive(
    contract = "balcon_estate",
    name = "deposit",
    parameter = "ItemId",
    error = "Error",
    mutable,
    payable,
    enable_logger
)]
fn deposit(
    ctx: &ReceiveContext,
    host: &mut Host<State>,
    amount: Amount,
    logger: &mut Logger,
) -> Result<(), Error> {
    let id: ItemId = ctx.parameter_cursor().get()?;
    let state = host.state_mut();
    ensure_owner(ctx, state)?;
    ensure_active(state)?;
    apply_fund(state, id, amount, logger)
}

/// Applies a batch of item operations in order, in one wallet signature.
/// Owner only, while Active. The attached CCD must equal the sum of every Add
/// and Fund amount exactly. Any failing op rejects the whole call, so nothing
/// changes. Returns the ids created by Add ops, in order.
#[receive(
    contract = "balcon_estate",
    name = "editItems",
    parameter = "Vec<ItemOp>",
    return_value = "Vec<ItemId>",
    error = "Error",
    mutable,
    payable,
    enable_logger
)]
fn edit_items(
    ctx: &ReceiveContext,
    host: &mut Host<State>,
    amount: Amount,
    logger: &mut Logger,
) -> Result<Vec<ItemId>, Error> {
    let ops: Vec<ItemOp> = ctx.parameter_cursor().get()?;
    let state = host.state_mut();
    ensure_owner(ctx, state)?;
    ensure_active(state)?;
    ensure!(!ops.is_empty(), Error::EmptyBatch);
    ensure!(ops.len() <= MAX_BATCH_OPS as usize, Error::BatchTooLarge);
    let mut total = Amount::zero();
    for op in &ops {
        let op_amount = match op {
            ItemOp::Add {
                amount,
                ..
            }
            | ItemOp::Fund {
                amount,
                ..
            } => *amount,
            ItemOp::Update {
                ..
            } => Amount::zero(),
        };
        total = total.checked_add(op_amount).ok_or(Error::Overflow)?;
    }
    ensure!(total == amount, Error::AmountMismatch);
    let mut created = Vec::new();
    for op in ops {
        match op {
            ItemOp::Add {
                kind,
                nominee_commitment,
                sealed_hash,
                amount,
            } => {
                let id = apply_add(state, kind, nominee_commitment, sealed_hash, logger)?;
                if amount > Amount::zero() {
                    // Same rules as deposit: an OffChain item with an amount
                    // fails here with NotCcdItem.
                    apply_fund(state, id, amount, logger)?;
                }
                created.push(id);
            }
            ItemOp::Update {
                id,
                nominee_commitment,
                sealed_hash,
            } => apply_update(state, id, nominee_commitment, sealed_hash, logger)?,
            ItemOp::Fund {
                id,
                amount,
            } => apply_fund(state, id, amount, logger)?,
        }
    }
    Ok(created)
}

/// Returns CCD from an item to the owner. Owner only, while Active.
#[receive(
    contract = "balcon_estate",
    name = "withdraw",
    parameter = "WithdrawParams",
    error = "Error",
    mutable,
    enable_logger
)]
fn withdraw(
    ctx: &ReceiveContext,
    host: &mut Host<State>,
    logger: &mut Logger,
) -> Result<(), Error> {
    let params: WithdrawParams = ctx.parameter_cursor().get()?;
    let owner = {
        let state = host.state_mut();
        ensure_owner(ctx, state)?;
        ensure_active(state)?;
        ensure!(params.amount > Amount::zero(), Error::ZeroAmount);
        let mut item = state.items.get_mut(&params.id).ok_or(Error::ItemNotFound)?;
        ensure!(item.kind == ItemKind::Ccd, Error::NotCcdItem);
        ensure!(!item.released, Error::AlreadyReleased);
        item.amount = item.amount.checked_sub(params.amount).ok_or(Error::InsufficientFunds)?;
        state.owner
    };
    host.invoke_transfer(&owner, params.amount)?;
    logger.log(&Event::Withdrawn {
        id:     params.id,
        amount: params.amount,
    })?;
    Ok(())
}

/// Sets or clears the heartbeat key. Owner only (wallet-signed), in any status
/// except Settled. The nonce is not reset, so signatures made for an earlier
/// key can never be replayed.
#[receive(
    contract = "balcon_estate",
    name = "setHeartbeatKey",
    parameter = "Option<PublicKeyEd25519>",
    error = "Error",
    mutable,
    enable_logger
)]
fn set_heartbeat_key(
    ctx: &ReceiveContext,
    host: &mut Host<State>,
    logger: &mut Logger,
) -> Result<(), Error> {
    let key: Option<PublicKeyEd25519> = ctx.parameter_cursor().get()?;
    let state = host.state_mut();
    ensure_owner(ctx, state)?;
    ensure!(state.status != Status::Settled, Error::WrongStatus);
    state.heartbeat_key = key;
    logger.log(&Event::HeartbeatKeySet {
        key,
    })?;
    Ok(())
}

/// The message a heartbeat key signs: the domain prefix, then the contract
/// index, subindex, nonce and expiry in milliseconds, each as u64 little
/// endian.
pub fn heartbeat_message(contract: ContractAddress, nonce: u64, expiry: Timestamp) -> Vec<u8> {
    let mut msg = Vec::with_capacity(HEARTBEAT_DOMAIN.len() + 32);
    msg.extend_from_slice(HEARTBEAT_DOMAIN);
    msg.extend_from_slice(&contract.index.to_le_bytes());
    msg.extend_from_slice(&contract.subindex.to_le_bytes());
    msg.extend_from_slice(&nonce.to_le_bytes());
    msg.extend_from_slice(&expiry.timestamp_millis().to_le_bytes());
    msg
}

/// Extends the check-in with a signature from the heartbeat key. Any sender
/// may submit it (the sponsor service does). Only while Active and on time,
/// and at most `max_heartbeat_streak` times in a row. Never touches items,
/// attestations, funds, the key or any setting.
#[receive(
    contract = "balcon_estate",
    name = "heartbeatCheckIn",
    parameter = "HeartbeatParams",
    error = "Error",
    mutable,
    enable_logger,
    crypto_primitives
)]
fn heartbeat_check_in(
    ctx: &ReceiveContext,
    host: &mut Host<State>,
    logger: &mut Logger,
    crypto_primitives: &CryptoPrimitives,
) -> Result<(), Error> {
    let params: HeartbeatParams = ctx.parameter_cursor().get()?;
    let now = ctx.metadata().slot_time();
    let state = host.state_mut();
    ensure_active(state)?;
    let key = state.heartbeat_key.ok_or(Error::HeartbeatNotSet)?;
    let deadline =
        state.last_checkin.checked_add(state.checkin_interval).ok_or(Error::Overflow)?;
    ensure!(now <= deadline, Error::CheckinOverdue);
    ensure!(params.nonce == state.heartbeat_nonce, Error::BadNonce);
    ensure!(now < params.expiry, Error::Expired);
    ensure!(state.heartbeat_streak < state.max_heartbeat_streak, Error::StreakCapReached);
    let msg = heartbeat_message(ctx.self_address(), params.nonce, params.expiry);
    ensure!(
        crypto_primitives.verify_ed25519_signature(key, params.signature, &msg),
        Error::BadSignature
    );
    state.last_checkin = now;
    state.heartbeat_nonce = state.heartbeat_nonce.checked_add(1).ok_or(Error::Overflow)?;
    state.heartbeat_streak += 1;
    let (nonce, streak) = (params.nonce, state.heartbeat_streak);
    logger.log(&Event::HeartbeatCheckedIn {
        at: now,
        nonce,
        streak,
    })?;
    Ok(())
}

/// Proves the owner is alive. Allowed until the estate settles. Resets the
/// heartbeat streak. In Challenge it returns the estate to Active and voids
/// every unreleased attestation.
#[receive(contract = "balcon_estate", name = "checkIn", error = "Error", mutable, enable_logger)]
fn check_in(
    ctx: &ReceiveContext,
    host: &mut Host<State>,
    logger: &mut Logger,
) -> Result<(), Error> {
    let now = ctx.metadata().slot_time();
    let state = host.state_mut();
    ensure_owner(ctx, state)?;
    ensure!(state.status != Status::Settled, Error::WrongStatus);
    let mut voided = 0u32;
    for (_, mut item) in state.items.iter_mut() {
        if !item.released && item.attestation.is_some() {
            item.attestation = None;
            voided += 1;
        }
    }
    state.last_checkin = now;
    state.heartbeat_streak = 0;
    state.status = Status::Active;
    logger.log(&Event::CheckedIn {
        at: now,
        voided,
    })?;
    Ok(())
}

/// Opens the challenge once the check-in interval has passed. Anyone.
#[receive(contract = "balcon_estate", name = "openChallenge", error = "Error", mutable, enable_logger)]
fn open_challenge(
    ctx: &ReceiveContext,
    host: &mut Host<State>,
    logger: &mut Logger,
) -> Result<(), Error> {
    let now = ctx.metadata().slot_time();
    let state = host.state_mut();
    ensure_active(state)?;
    let deadline =
        state.last_checkin.checked_add(state.checkin_interval).ok_or(Error::Overflow)?;
    ensure!(now > deadline, Error::IntervalNotElapsed);
    state.status = Status::Challenge {
        since: now,
    };
    logger.log(&Event::ChallengeOpened {
        at: now,
    })?;
    Ok(())
}

/// Records the heir for one item. Executor only, in Challenge. An attested
/// item cannot be attested again until the attestation is revoked or voided.
#[receive(
    contract = "balcon_estate",
    name = "attestClaim",
    parameter = "AttestParams",
    error = "Error",
    mutable,
    enable_logger
)]
fn attest_claim(
    ctx: &ReceiveContext,
    host: &mut Host<State>,
    logger: &mut Logger,
) -> Result<(), Error> {
    let params: AttestParams = ctx.parameter_cursor().get()?;
    let now = ctx.metadata().slot_time();
    let state = host.state_mut();
    ensure_executor(ctx, state)?;
    ensure_challenge(state)?;
    ensure!(params.heir != state.owner && params.heir != state.executor, Error::InvalidHeir);
    let mut item = state.items.get_mut(&params.id).ok_or(Error::ItemNotFound)?;
    ensure!(!item.released, Error::AlreadyReleased);
    ensure!(item.attestation.is_none(), Error::AlreadyAttested);
    item.attestation = Some(Attestation {
        heir:         params.heir,
        proof_anchor: params.proof_anchor,
        at:           now,
    });
    drop(item);
    state.executor_seen = now;
    logger.log(&Event::ClaimAttested {
        id: params.id,
        heir: params.heir,
        proof_anchor: params.proof_anchor,
        at: now,
    })?;
    Ok(())
}

/// Lets the executor withdraw its own attestation before release, in public.
/// Executor only, in Challenge.
#[receive(
    contract = "balcon_estate",
    name = "revokeAttestation",
    parameter = "ItemId",
    error = "Error",
    mutable,
    enable_logger
)]
fn revoke_attestation(
    ctx: &ReceiveContext,
    host: &mut Host<State>,
    logger: &mut Logger,
) -> Result<(), Error> {
    let id: ItemId = ctx.parameter_cursor().get()?;
    let now = ctx.metadata().slot_time();
    let state = host.state_mut();
    ensure_executor(ctx, state)?;
    ensure_challenge(state)?;
    let mut item = state.items.get_mut(&id).ok_or(Error::ItemNotFound)?;
    ensure!(!item.released, Error::AlreadyReleased);
    ensure!(item.attestation.is_some(), Error::NotAttested);
    item.attestation = None;
    drop(item);
    state.executor_seen = now;
    logger.log(&Event::AttestationRevoked {
        id,
        at: now,
    })?;
    Ok(())
}

/// Pays an item to its attested heir once the challenge period has passed
/// since the attestation. Anyone may call it; in practice the heir does, with
/// the fee sponsored. Works for amount 0, so off-chain items release too.
/// Settles the estate when every item is released.
#[receive(
    contract = "balcon_estate",
    name = "release",
    parameter = "ItemId",
    error = "Error",
    mutable,
    enable_logger
)]
fn release(
    ctx: &ReceiveContext,
    host: &mut Host<State>,
    logger: &mut Logger,
) -> Result<(), Error> {
    let id: ItemId = ctx.parameter_cursor().get()?;
    let now = ctx.metadata().slot_time();
    let (heir, amount, settled) = {
        let state = host.state_mut();
        ensure_challenge(state)?;
        let challenge_period = state.challenge_period;
        let (heir, amount) = {
            let mut item = state.items.get_mut(&id).ok_or(Error::ItemNotFound)?;
            ensure!(!item.released, Error::AlreadyReleased);
            let attestation = item.attestation.ok_or(Error::NotAttested)?;
            let ready_at =
                attestation.at.checked_add(challenge_period).ok_or(Error::Overflow)?;
            ensure!(now >= ready_at, Error::ChallengeNotElapsed);
            item.released = true;
            (attestation.heir, item.amount)
        };
        let settled = state.items.iter().all(|(_, item)| item.released);
        if settled {
            state.status = Status::Settled;
        }
        (heir, amount, settled)
    };
    if amount > Amount::zero() {
        host.invoke_transfer(&heir, amount)?;
    }
    logger.log(&Event::Released {
        id,
        heir,
        amount,
        at: now,
    })?;
    if settled {
        logger.log(&Event::Settled {
            at: now,
        })?;
    }
    Ok(())
}

/// Returns the estate's status and items. Hashes only.
#[receive(contract = "balcon_estate", name = "view", return_value = "ViewState", error = "Error")]
fn view(_ctx: &ReceiveContext, host: &Host<State>) -> Result<ViewState, Error> {
    let state = host.state();
    let items = state.items.iter().map(|(id, item)| (*id, *item)).collect();
    Ok(ViewState {
        owner: state.owner,
        executor: state.executor,
        checkin_interval: state.checkin_interval,
        challenge_period: state.challenge_period,
        last_checkin: state.last_checkin,
        status: state.status,
        items,
        heartbeat_key: state.heartbeat_key,
        heartbeat_nonce: state.heartbeat_nonce,
        heartbeat_streak: state.heartbeat_streak,
        max_heartbeat_streak: state.max_heartbeat_streak,
        backup_executor: state.backup_executor,
        executor_seen: state.executor_seen,
    })
}

/// Replaces the executor and sets or clears the backup executor. Owner only,
/// while Active. Neither may be the owner, and the backup is not the executor.
#[receive(
    contract = "balcon_estate",
    name = "setExecutors",
    parameter = "ExecutorsParams",
    error = "Error",
    mutable,
    enable_logger
)]
fn set_executors(
    ctx: &ReceiveContext,
    host: &mut Host<State>,
    logger: &mut Logger,
) -> Result<(), Error> {
    let params: ExecutorsParams = ctx.parameter_cursor().get()?;
    let state = host.state_mut();
    ensure_owner(ctx, state)?;
    ensure_active(state)?;
    ensure!(params.executor != state.owner, Error::ExecutorIsOwner);
    if let Some(backup) = params.backup_executor {
        ensure!(backup != state.owner && backup != params.executor, Error::InvalidExecutor);
    }
    state.executor = params.executor;
    state.backup_executor = params.backup_executor;
    logger.log(&Event::ExecutorsSet {
        executor:        params.executor,
        backup_executor: params.backup_executor,
    })?;
    Ok(())
}

/// The executor shows it is alive while claims are open, so its backup cannot
/// take over while it is merely waiting for heirs. Executor only, in Challenge.
#[receive(contract = "balcon_estate", name = "executorPing", error = "Error", mutable, enable_logger)]
fn executor_ping(
    ctx: &ReceiveContext,
    host: &mut Host<State>,
    logger: &mut Logger,
) -> Result<(), Error> {
    let now = ctx.metadata().slot_time();
    let state = host.state_mut();
    ensure_executor(ctx, state)?;
    ensure_challenge(state)?;
    state.executor_seen = now;
    logger.log(&Event::ExecutorPinged {
        at: now,
    })?;
    Ok(())
}

/// The backup executor takes the executor's place. Only while claims are open
/// and once `TAKEOVER_PERIODS` challenge periods have passed since the later
/// of the challenge opening and the executor's last sign of life (a ping, an
/// attestation or a revocation). Attestations already made stay, and still
/// release only after their own waiting period.
#[receive(contract = "balcon_estate", name = "takeOver", error = "Error", mutable, enable_logger)]
fn take_over(
    ctx: &ReceiveContext,
    host: &mut Host<State>,
    logger: &mut Logger,
) -> Result<(), Error> {
    let now = ctx.metadata().slot_time();
    let state = host.state_mut();
    let backup = state.backup_executor.ok_or(Error::NotBackupExecutor)?;
    ensure!(ctx.sender().matches_account(&backup), Error::NotBackupExecutor);
    let since = match state.status {
        Status::Challenge {
            since,
        } => since,
        _ => return Err(Error::WrongStatus),
    };
    let last_action = if state.executor_seen > since {
        state.executor_seen
    } else {
        since
    };
    let wait = Duration::from_millis(
        state.challenge_period.millis().checked_mul(TAKEOVER_PERIODS).ok_or(Error::Overflow)?,
    );
    let allowed_at = last_action.checked_add(wait).ok_or(Error::Overflow)?;
    ensure!(now >= allowed_at, Error::TakeOverTooEarly);
    state.executor = backup;
    state.backup_executor = None;
    state.executor_seen = now;
    logger.log(&Event::ExecutorTakenOver {
        executor: backup,
        at:       now,
    })?;
    Ok(())
}
