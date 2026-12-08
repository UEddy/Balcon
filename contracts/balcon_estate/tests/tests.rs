//! Integration tests for balcon_estate, run against the built Wasm module on
//! a local simulated chain. Build and run with `cargo concordium test`.

use balcon_estate::*;
use concordium_smart_contract_testing::*;
use concordium_std::{HashSha2256, PublicKeyEd25519, Serial, SignatureEd25519};
use ed25519_dalek::{Signer as _, SigningKey};

const OWNER: AccountAddress = AccountAddress([1u8; 32]);
const EXECUTOR: AccountAddress = AccountAddress([2u8; 32]);
const HEIR: AccountAddress = AccountAddress([3u8; 32]);
const HEIR_TWO: AccountAddress = AccountAddress([4u8; 32]);
const STRANGER: AccountAddress = AccountAddress([5u8; 32]);

const INITIAL_BALANCE: Amount = Amount::from_ccd(1_000_000);
const SIGNER: Signer = Signer::with_one_key();
const ENERGY: Energy = Energy { energy: 100_000 };

/// Demo timings: 3 minute check-in interval, 2 minute challenge period.
const INTERVAL: Duration = Duration::from_minutes(3);
const PERIOD: Duration = Duration::from_minutes(2);
const MS: Duration = Duration::from_millis(1);

const COMMITMENT: HashSha2256 = HashSha2256([7u8; 32]);
const SEALED: HashSha2256 = HashSha2256([8u8; 32]);
const ANCHOR: HashSha2256 = HashSha2256([9u8; 32]);

/// Energy budget for batch calls, well above what a full batch uses.
const BATCH_ENERGY: Energy = Energy { energy: 1_000_000 };

/// Demo heartbeat cap.
const STREAK: u32 = 2;

struct Env {
    chain:    Chain,
    contract: ContractAddress,
}

fn new_chain() -> (Chain, ModuleReference) {
    let mut chain = Chain::new_with_time(Timestamp::from_timestamp_millis(1_765_000_000_000));
    for acc in [OWNER, EXECUTOR, HEIR, HEIR_TWO, STRANGER] {
        chain.create_account(Account::new(acc, INITIAL_BALANCE));
    }
    let path = std::env::var(CONTRACT_MODULE_OUTPUT_PATH_ENV_VAR)
        .unwrap_or_else(|_| "concordium-out/module.wasm.v1".to_string());
    let module = module_load_v1(path).expect("module exists; build with cargo concordium test");
    let deployment = chain.module_deploy_v1(SIGNER, OWNER, module).expect("deploy module");
    (chain, deployment.module_reference)
}

fn init_with(
    chain: &mut Chain,
    mod_ref: ModuleReference,
    sender: AccountAddress,
    params: &InitParams,
) -> Result<ContractInitSuccess, ContractInitError> {
    chain.contract_init(SIGNER, sender, ENERGY, InitContractPayload {
        amount: Amount::zero(),
        mod_ref,
        init_name: OwnedContractName::new_unchecked("init_balcon_estate".to_string()),
        param: OwnedParameter::from_serial(params).expect("param size"),
    })
}

fn default_params() -> InitParams {
    InitParams {
        executor:             EXECUTOR,
        checkin_interval:     INTERVAL,
        challenge_period:     PERIOD,
        max_heartbeat_streak: STREAK,
        heartbeat_key:        None,
    }
}

fn setup() -> Env {
    let (mut chain, mod_ref) = new_chain();
    let init = init_with(&mut chain, mod_ref, OWNER, &default_params()).expect("init");
    Env {
        chain,
        contract: init.contract_address,
    }
}

impl Env {
    fn call<P: Serial>(
        &mut self,
        sender: AccountAddress,
        entrypoint: &str,
        param: &P,
        amount: Amount,
    ) -> Result<ContractInvokeSuccess, ContractInvokeError> {
        self.chain.contract_update(
            SIGNER,
            sender,
            Address::Account(sender),
            ENERGY,
            UpdateContractPayload {
                address: self.contract,
                amount,
                receive_name: OwnedReceiveName::new_unchecked(format!(
                    "balcon_estate.{entrypoint}"
                )),
                message: OwnedParameter::from_serial(param).expect("param size"),
            },
        )
    }

    fn ok<P: Serial>(&mut self, sender: AccountAddress, entrypoint: &str, param: &P) {
        self.call(sender, entrypoint, param, Amount::zero())
            .unwrap_or_else(|e| panic!("{entrypoint} should succeed: {:?}", err_of(&e)));
    }

    fn fails<P: Serial>(
        &mut self,
        sender: AccountAddress,
        entrypoint: &str,
        param: &P,
        amount: Amount,
    ) -> Error {
        let e = self
            .call(sender, entrypoint, param, amount)
            .err()
            .unwrap_or_else(|| panic!("{entrypoint} should fail"));
        err_of(&e)
    }

    fn add_item(&mut self, kind: ItemKind) -> ItemId {
        let params = AddItemParams {
            kind,
            nominee_commitment: COMMITMENT,
            sealed_hash: SEALED,
        };
        self.call(OWNER, "addItem", &params, Amount::zero())
            .expect("addItem")
            .parse_return_value()
            .expect("item id")
    }

    fn deposit(&mut self, id: ItemId, ccd: u64) {
        self.call(OWNER, "deposit", &id, Amount::from_micro_ccd(ccd)).expect("deposit");
    }

    fn tick(&mut self, d: Duration) { self.chain.tick_block_time(d).expect("tick"); }

    fn open_challenge(&mut self) {
        self.tick(INTERVAL);
        self.tick(MS);
        self.ok(STRANGER, "openChallenge", &());
    }

    fn attest(&mut self, id: ItemId, heir: AccountAddress) {
        self.ok(EXECUTOR, "attestClaim", &AttestParams {
            id,
            heir,
            proof_anchor: ANCHOR,
        });
    }

    fn edit(
        &mut self,
        sender: AccountAddress,
        ops: &Vec<ItemOp>,
        amount: Amount,
    ) -> Result<ContractInvokeSuccess, ContractInvokeError> {
        self.chain.contract_update(
            SIGNER,
            sender,
            Address::Account(sender),
            BATCH_ENERGY,
            UpdateContractPayload {
                address: self.contract,
                amount,
                receive_name: OwnedReceiveName::new_unchecked("balcon_estate.editItems".to_string()),
                message: OwnedParameter::from_serial(ops).expect("param size"),
            },
        )
    }

    fn edit_ok(&mut self, ops: &Vec<ItemOp>, amount: Amount) -> Vec<ItemId> {
        self.edit(OWNER, ops, amount)
            .unwrap_or_else(|e| panic!("editItems should succeed: {:?}", err_of(&e)))
            .parse_return_value()
            .expect("created ids")
    }

    fn edit_err(&mut self, sender: AccountAddress, ops: &Vec<ItemOp>, amount: Amount) -> Error {
        err_of(&self.edit(sender, ops, amount).expect_err("editItems should fail"))
    }

    fn set_key(&mut self, key: Option<&SigningKey>) {
        let pk = key.map(public_key);
        self.ok(OWNER, "setHeartbeatKey", &pk);
    }

    /// Signs and submits the next heartbeat, as the sponsor service would.
    fn heartbeat(&mut self, key: &SigningKey) -> Result<ContractInvokeSuccess, ContractInvokeError> {
        let nonce = self.view().heartbeat_nonce;
        let expiry = self.expiry();
        let signature = sign(key, self.contract, nonce, expiry);
        self.send_heartbeat(nonce, expiry, signature)
    }

    fn send_heartbeat(
        &mut self,
        nonce: u64,
        expiry: Timestamp,
        signature: SignatureEd25519,
    ) -> Result<ContractInvokeSuccess, ContractInvokeError> {
        self.call(
            STRANGER,
            "heartbeatCheckIn",
            &HeartbeatParams {
                nonce,
                expiry,
                signature,
            },
            Amount::zero(),
        )
    }

    fn heartbeat_err(&mut self, key: &SigningKey) -> Error {
        err_of(&self.heartbeat(key).expect_err("heartbeat should fail"))
    }

    fn expiry(&self) -> Timestamp {
        self.chain.block_time().checked_add(Duration::from_minutes(5)).unwrap()
    }

    fn view(&self) -> ViewState {
        self.chain
            .contract_invoke(
                STRANGER,
                Address::Account(STRANGER),
                ENERGY,
                UpdateContractPayload {
                    address:      self.contract,
                    amount:       Amount::zero(),
                    receive_name: OwnedReceiveName::new_unchecked(
                        "balcon_estate.view".to_string(),
                    ),
                    message:      OwnedParameter::empty(),
                },
            )
            .expect("view")
            .parse_return_value()
            .expect("view state")
    }

    fn item(&self, id: ItemId) -> Item {
        self.view().items.into_iter().find(|(i, _)| *i == id).expect("item").1
    }

    fn balance(&self) -> Amount { self.chain.contract_balance(self.contract).expect("contract") }

    fn available(&self, acc: AccountAddress) -> Amount {
        self.chain.account_balance_available(acc).expect("account")
    }

    /// The contract balance must equal the sum of unreleased item amounts.
    fn assert_balance_invariant(&self) {
        let sum = self
            .view()
            .items
            .iter()
            .filter(|(_, item)| !item.released)
            .fold(Amount::zero(), |acc, (_, item)| acc + item.amount);
        assert_eq!(self.balance(), sum, "contract balance equals unreleased item amounts");
    }
}

fn key(seed: u8) -> SigningKey { SigningKey::from_bytes(&[seed; 32]) }

fn public_key(key: &SigningKey) -> PublicKeyEd25519 {
    PublicKeyEd25519(key.verifying_key().to_bytes())
}

/// Builds the heartbeat message from the spec, independently of the contract's
/// own helper: ASCII "balcon:heartbeat:v1", then contract index, subindex,
/// nonce and expiry millis, each u64 little endian.
fn spec_message(index: u64, subindex: u64, nonce: u64, expiry: Timestamp) -> Vec<u8> {
    let mut msg = b"balcon:heartbeat:v1".to_vec();
    msg.extend_from_slice(&index.to_le_bytes());
    msg.extend_from_slice(&subindex.to_le_bytes());
    msg.extend_from_slice(&nonce.to_le_bytes());
    msg.extend_from_slice(&expiry.timestamp_millis().to_le_bytes());
    msg
}

fn sign_raw(key: &SigningKey, msg: &[u8]) -> SignatureEd25519 {
    SignatureEd25519(key.sign(msg).to_bytes())
}

fn sign(key: &SigningKey, contract: ContractAddress, nonce: u64, expiry: Timestamp) -> SignatureEd25519 {
    sign_raw(key, &spec_message(contract.index, contract.subindex, nonce, expiry))
}

fn err_of(e: &ContractInvokeError) -> Error {
    e.parse_return_value().expect("contract error value")
}

/// Init rejections carry no return value on chain, only the reject code.
/// The derived `Reject` gives variant n the code -(n + 1).
fn reject_code(e: Error) -> i32 { -(i32::from(to_bytes(&e)[0]) + 1) }

fn init_reject_code(e: &ContractInitError) -> i32 {
    match &e.kind {
        ContractInitErrorKind::ExecutionError {
            error: InitExecutionError::Reject {
                reason,
                ..
            },
            ..
        } => *reason,
        other => panic!("init failed without a contract rejection: {other:?}"),
    }
}

fn attest_params(id: ItemId, heir: AccountAddress) -> AttestParams {
    AttestParams {
        id,
        heir,
        proof_anchor: ANCHOR,
    }
}

fn events(s: &ContractInvokeSuccess) -> Vec<Event> {
    s.events()
        .flat_map(|(_, evs)| evs.iter().map(|e| e.parse::<Event>().expect("event")))
        .collect()
}

// Init

#[test]
fn init_rejects_executor_equal_to_owner() {
    let (mut chain, mod_ref) = new_chain();
    let params = InitParams {
        executor: OWNER,
        ..default_params()
    };
    let e = init_with(&mut chain, mod_ref, OWNER, &params).expect_err("must fail");
    assert_eq!(init_reject_code(&e), reject_code(Error::ExecutorIsOwner));
}

#[test]
fn init_rejects_zero_durations() {
    let (mut chain, mod_ref) = new_chain();
    for params in [
        InitParams {
            checkin_interval: Duration::from_millis(0),
            ..default_params()
        },
        InitParams {
            challenge_period: Duration::from_millis(0),
            ..default_params()
        },
    ] {
        let e = init_with(&mut chain, mod_ref, OWNER, &params).expect_err("must fail");
        assert_eq!(init_reject_code(&e), reject_code(Error::InvalidDuration));
    }
}

#[test]
fn init_sets_owner_executor_and_active() {
    let env = setup();
    let v = env.view();
    assert_eq!(v.owner, OWNER);
    assert_eq!(v.executor, EXECUTOR);
    assert_eq!(v.status, Status::Active);
    assert_eq!(v.checkin_interval, INTERVAL);
    assert_eq!(v.challenge_period, PERIOD);
    assert!(v.items.is_empty());
}

// Owner-only calls

#[test]
fn owner_only_calls_rejected_for_every_other_account() {
    let mut env = setup();
    let id = env.add_item(ItemKind::Ccd);
    env.deposit(id, 1_000);
    let add = AddItemParams {
        kind:               ItemKind::OffChain,
        nominee_commitment: COMMITMENT,
        sealed_hash:        SEALED,
    };
    let update = UpdateItemParams {
        id,
        nominee_commitment: COMMITMENT,
        sealed_hash: SEALED,
    };
    let withdraw = WithdrawParams {
        id,
        amount: Amount::from_micro_ccd(1),
    };
    for who in [EXECUTOR, HEIR, STRANGER] {
        assert_eq!(env.fails(who, "addItem", &add, Amount::zero()), Error::NotOwner);
        assert_eq!(env.fails(who, "updateItem", &update, Amount::zero()), Error::NotOwner);
        assert_eq!(
            env.fails(who, "deposit", &id, Amount::from_micro_ccd(1)),
            Error::NotOwner
        );
        assert_eq!(env.fails(who, "withdraw", &withdraw, Amount::zero()), Error::NotOwner);
        assert_eq!(env.fails(who, "checkIn", &(), Amount::zero()), Error::NotOwner);
    }
    // The owner can do all of them.
    env.add_item(ItemKind::OffChain);
    env.ok(OWNER, "updateItem", &update);
    env.deposit(id, 1);
    env.ok(OWNER, "withdraw", &withdraw);
    env.ok(OWNER, "checkIn", &());
}

#[test]
fn add_and_update_only_while_active() {
    let mut env = setup();
    let id = env.add_item(ItemKind::OffChain);
    env.open_challenge();
    let add = AddItemParams {
        kind:               ItemKind::Ccd,
        nominee_commitment: COMMITMENT,
        sealed_hash:        SEALED,
    };
    let update = UpdateItemParams {
        id,
        nominee_commitment: HashSha2256([0u8; 32]),
        sealed_hash: SEALED,
    };
    assert_eq!(env.fails(OWNER, "addItem", &add, Amount::zero()), Error::WrongStatus);
    assert_eq!(env.fails(OWNER, "updateItem", &update, Amount::zero()), Error::WrongStatus);
    assert_eq!(env.fails(OWNER, "deposit", &id, Amount::from_ccd(1)), Error::WrongStatus);
}

#[test]
fn deposit_rules() {
    let mut env = setup();
    let ccd = env.add_item(ItemKind::Ccd);
    let off = env.add_item(ItemKind::OffChain);
    assert_eq!(env.fails(OWNER, "deposit", &off, Amount::from_ccd(1)), Error::NotCcdItem);
    assert_eq!(env.fails(OWNER, "deposit", &ccd, Amount::zero()), Error::ZeroAmount);
    assert_eq!(env.fails(OWNER, "deposit", &99u32, Amount::from_ccd(1)), Error::ItemNotFound);
    env.deposit(ccd, 5_000_000);
    env.deposit(ccd, 2_000_000);
    assert_eq!(env.item(ccd).amount, Amount::from_ccd(7));
    assert_eq!(env.balance(), Amount::from_ccd(7));
}

#[test]
fn withdraw_cannot_exceed_item_amount() {
    let mut env = setup();
    let id = env.add_item(ItemKind::Ccd);
    env.deposit(id, 1_000);
    let too_much = WithdrawParams {
        id,
        amount: Amount::from_micro_ccd(1_001),
    };
    assert_eq!(env.fails(OWNER, "withdraw", &too_much, Amount::zero()), Error::InsufficientFunds);
    let before = env.available(OWNER);
    let all = WithdrawParams {
        id,
        amount: Amount::from_micro_ccd(1_000),
    };
    let res = env.call(OWNER, "withdraw", &all, Amount::zero()).expect("withdraw");
    assert_eq!(env.available(OWNER), before + Amount::from_micro_ccd(1_000) - res.transaction_fee);
    assert_eq!(env.balance(), Amount::zero());
}

#[test]
fn item_count_is_capped() {
    let mut env = setup();
    for _ in 0..MAX_ITEMS {
        env.add_item(ItemKind::OffChain);
    }
    let add = AddItemParams {
        kind:               ItemKind::OffChain,
        nominee_commitment: COMMITMENT,
        sealed_hash:        SEALED,
    };
    assert_eq!(env.fails(OWNER, "addItem", &add, Amount::zero()), Error::TooManyItems);
}

// Challenge

#[test]
fn open_challenge_rejected_before_interval_accepted_after() {
    let mut env = setup();
    assert_eq!(env.fails(STRANGER, "openChallenge", &(), Amount::zero()), Error::IntervalNotElapsed);
    env.tick(INTERVAL);
    // Exactly at the deadline is still too early: it must be strictly after.
    assert_eq!(env.fails(STRANGER, "openChallenge", &(), Amount::zero()), Error::IntervalNotElapsed);
    env.tick(MS);
    env.ok(STRANGER, "openChallenge", &());
    assert!(matches!(env.view().status, Status::Challenge { .. }));
    // Cannot be opened twice.
    assert_eq!(env.fails(STRANGER, "openChallenge", &(), Amount::zero()), Error::WrongStatus);
}

#[test]
fn check_in_resets_the_interval() {
    let mut env = setup();
    env.tick(INTERVAL);
    env.ok(OWNER, "checkIn", &());
    env.tick(MS);
    assert_eq!(env.fails(STRANGER, "openChallenge", &(), Amount::zero()), Error::IntervalNotElapsed);
}

// Attestation

#[test]
fn attest_rejected_from_non_executor_and_while_active() {
    let mut env = setup();
    let id = env.add_item(ItemKind::Ccd);
    let p = attest_params(id, HEIR);
    assert_eq!(env.fails(EXECUTOR, "attestClaim", &p, Amount::zero()), Error::WrongStatus);
    env.open_challenge();
    for who in [OWNER, HEIR, STRANGER] {
        assert_eq!(env.fails(who, "attestClaim", &p, Amount::zero()), Error::NotExecutor);
    }
    env.ok(EXECUTOR, "attestClaim", &p);
    let a = env.item(id).attestation.expect("attested");
    assert_eq!(a.heir, HEIR);
    assert_eq!(a.proof_anchor, ANCHOR);
}

#[test]
fn attest_naming_executor_or_owner_as_heir_rejected() {
    let mut env = setup();
    let id = env.add_item(ItemKind::Ccd);
    env.open_challenge();
    for heir in [OWNER, EXECUTOR] {
        assert_eq!(
            env.fails(EXECUTOR, "attestClaim", &attest_params(id, heir), Amount::zero()),
            Error::InvalidHeir
        );
    }
}

#[test]
fn attest_on_attested_item_rejected() {
    let mut env = setup();
    let id = env.add_item(ItemKind::Ccd);
    env.open_challenge();
    env.attest(id, HEIR);
    assert_eq!(
        env.fails(EXECUTOR, "attestClaim", &attest_params(id, HEIR_TWO), Amount::zero()),
        Error::AlreadyAttested
    );
    assert_eq!(env.item(id).attestation.unwrap().heir, HEIR);
}

// Release

#[test]
fn release_rejected_before_challenge_period_pays_heir_after() {
    let mut env = setup();
    let id = env.add_item(ItemKind::Ccd);
    env.add_item(ItemKind::OffChain); // keeps the estate from settling
    env.deposit(id, 25_000_000);
    env.open_challenge();
    assert_eq!(env.fails(STRANGER, "release", &id, Amount::zero()), Error::NotAttested);
    env.attest(id, HEIR);
    env.tick(Duration::from_millis(PERIOD.millis() - 1));
    assert_eq!(env.fails(HEIR, "release", &id, Amount::zero()), Error::ChallengeNotElapsed);
    env.tick(MS); // now == attested_at + challenge_period
    let heir_before = env.available(HEIR);
    // A third party pays the fee here, so the heir's gain is exactly the item.
    let res = env.call(STRANGER, "release", &id, Amount::zero()).expect("release");
    assert_eq!(env.available(HEIR), heir_before + Amount::from_ccd(25));
    assert_eq!(env.balance(), Amount::zero());
    assert!(env.item(id).released);
    assert!(events(&res).contains(&Event::Released {
        id,
        heir: HEIR,
        amount: Amount::from_ccd(25),
        at: env.chain.block_time(),
    }));
    assert!(matches!(env.view().status, Status::Challenge { .. }));
}

#[test]
fn executor_receives_nothing_on_release() {
    let mut env = setup();
    let id = env.add_item(ItemKind::Ccd);
    env.deposit(id, 10_000_000);
    env.open_challenge();
    env.attest(id, HEIR);
    env.tick(PERIOD);
    let exec_before = env.available(EXECUTOR);
    env.ok(HEIR, "release", &id);
    assert_eq!(env.available(EXECUTOR), exec_before);
}

#[test]
fn double_release_of_one_item_fails() {
    let mut env = setup();
    let id = env.add_item(ItemKind::Ccd);
    env.add_item(ItemKind::OffChain);
    env.deposit(id, 1_000_000);
    env.open_challenge();
    env.attest(id, HEIR);
    env.tick(PERIOD);
    env.ok(STRANGER, "release", &id);
    let heir_after_first = env.available(HEIR);
    assert_eq!(env.fails(STRANGER, "release", &id, Amount::zero()), Error::AlreadyReleased);
    assert_eq!(env.available(HEIR), heir_after_first);
    assert_eq!(env.balance(), Amount::zero());
}

#[test]
fn release_of_off_chain_item_succeeds_and_logs_event() {
    let mut env = setup();
    let id = env.add_item(ItemKind::OffChain);
    env.add_item(ItemKind::OffChain);
    env.open_challenge();
    env.attest(id, HEIR);
    env.tick(PERIOD);
    let res = env.call(HEIR, "release", &id, Amount::zero()).expect("release");
    let at = env.chain.block_time();
    assert_eq!(events(&res), vec![Event::Released {
        id,
        heir: HEIR,
        amount: Amount::zero(),
        at,
    }]);
    assert!(env.item(id).released);
}

// Owner wins

#[test]
fn check_in_during_challenge_voids_attestations_and_release_fails() {
    let mut env = setup();
    let a = env.add_item(ItemKind::Ccd);
    let b = env.add_item(ItemKind::OffChain);
    env.deposit(a, 3_000_000);
    env.open_challenge();
    env.attest(a, HEIR);
    env.attest(b, HEIR_TWO);
    let res = env.call(OWNER, "checkIn", &(), Amount::zero()).expect("checkIn");
    assert!(events(&res).iter().any(|e| matches!(e, Event::CheckedIn { voided: 2, .. })));
    assert_eq!(env.view().status, Status::Active);
    assert!(env.item(a).attestation.is_none());
    assert!(env.item(b).attestation.is_none());
    env.tick(PERIOD);
    assert_eq!(env.fails(HEIR, "release", &a, Amount::zero()), Error::WrongStatus);
    // Even if a new challenge opens later, the old attestation is gone.
    env.open_challenge();
    assert_eq!(env.fails(HEIR, "release", &a, Amount::zero()), Error::NotAttested);
    assert_eq!(env.balance(), Amount::from_ccd(3));
}

#[test]
fn withdraw_blocked_once_challenge_starts() {
    let mut env = setup();
    let id = env.add_item(ItemKind::Ccd);
    env.deposit(id, 1_000_000);
    env.open_challenge();
    let w = WithdrawParams {
        id,
        amount: Amount::from_micro_ccd(1),
    };
    assert_eq!(env.fails(OWNER, "withdraw", &w, Amount::zero()), Error::WrongStatus);
}

#[test]
fn check_in_after_partial_release_voids_rest_keeps_released() {
    let mut env = setup();
    let a = env.add_item(ItemKind::Ccd);
    let b = env.add_item(ItemKind::Ccd);
    env.deposit(a, 4_000_000);
    env.deposit(b, 6_000_000);
    env.open_challenge();
    env.attest(a, HEIR);
    env.attest(b, HEIR_TWO);
    env.tick(PERIOD);
    env.ok(HEIR, "release", &a);
    env.ok(OWNER, "checkIn", &());
    let v = env.view();
    assert_eq!(v.status, Status::Active);
    assert!(env.item(a).released);
    assert!(env.item(b).attestation.is_none());
    assert!(!env.item(b).released);
    assert_eq!(env.fails(HEIR_TWO, "release", &b, Amount::zero()), Error::WrongStatus);
    // The released item cannot be touched; the rest is the owner's again.
    let wa = WithdrawParams {
        id:     a,
        amount: Amount::from_micro_ccd(1),
    };
    assert_eq!(env.fails(OWNER, "withdraw", &wa, Amount::zero()), Error::AlreadyReleased);
    env.ok(OWNER, "withdraw", &WithdrawParams {
        id:     b,
        amount: Amount::from_ccd(6),
    });
    assert_eq!(env.balance(), Amount::zero());
}

#[test]
fn releasing_last_item_settles_and_freezes_the_estate() {
    let mut env = setup();
    let a = env.add_item(ItemKind::Ccd);
    let b = env.add_item(ItemKind::OffChain);
    env.deposit(a, 2_000_000);
    env.open_challenge();
    env.attest(a, HEIR);
    env.attest(b, HEIR);
    env.tick(PERIOD);
    env.ok(HEIR, "release", &a);
    let res = env.call(HEIR, "release", &b, Amount::zero()).expect("release");
    let at = env.chain.block_time();
    assert!(events(&res).contains(&Event::Settled {
        at,
    }));
    assert_eq!(env.view().status, Status::Settled);
    let add = AddItemParams {
        kind:               ItemKind::Ccd,
        nominee_commitment: COMMITMENT,
        sealed_hash:        SEALED,
    };
    assert_eq!(env.fails(OWNER, "checkIn", &(), Amount::zero()), Error::WrongStatus);
    assert_eq!(env.fails(OWNER, "addItem", &add, Amount::zero()), Error::WrongStatus);
    assert_eq!(env.fails(OWNER, "deposit", &a, Amount::from_ccd(1)), Error::WrongStatus);
    assert_eq!(env.fails(STRANGER, "openChallenge", &(), Amount::zero()), Error::WrongStatus);
    assert_eq!(
        env.fails(EXECUTOR, "attestClaim", &attest_params(a, HEIR), Amount::zero()),
        Error::WrongStatus
    );
    assert_eq!(env.fails(EXECUTOR, "revokeAttestation", &a, Amount::zero()), Error::WrongStatus);
    assert_eq!(env.fails(HEIR, "release", &a, Amount::zero()), Error::WrongStatus);
}

// Revoke

#[test]
fn revoke_by_non_executor_rejected() {
    let mut env = setup();
    let id = env.add_item(ItemKind::Ccd);
    env.open_challenge();
    env.attest(id, HEIR);
    for who in [OWNER, HEIR, STRANGER] {
        assert_eq!(env.fails(who, "revokeAttestation", &id, Amount::zero()), Error::NotExecutor);
    }
    assert!(env.item(id).attestation.is_some());
}

#[test]
fn revoke_rejected_while_active_and_when_not_attested() {
    let mut env = setup();
    let id = env.add_item(ItemKind::Ccd);
    assert_eq!(env.fails(EXECUTOR, "revokeAttestation", &id, Amount::zero()), Error::WrongStatus);
    env.open_challenge();
    assert_eq!(env.fails(EXECUTOR, "revokeAttestation", &id, Amount::zero()), Error::NotAttested);
}

#[test]
fn revoke_after_release_rejected() {
    let mut env = setup();
    let a = env.add_item(ItemKind::Ccd);
    env.add_item(ItemKind::OffChain);
    env.deposit(a, 1_000_000);
    env.open_challenge();
    env.attest(a, HEIR);
    env.tick(PERIOD);
    env.ok(HEIR, "release", &a);
    assert_eq!(env.fails(EXECUTOR, "revokeAttestation", &a, Amount::zero()), Error::AlreadyReleased);
}

#[test]
fn release_after_revoke_fails_and_logs_event() {
    let mut env = setup();
    let id = env.add_item(ItemKind::Ccd);
    env.deposit(id, 1_000_000);
    env.open_challenge();
    env.attest(id, HEIR);
    let res = env.call(EXECUTOR, "revokeAttestation", &id, Amount::zero()).expect("revoke");
    let at = env.chain.block_time();
    assert_eq!(events(&res), vec![Event::AttestationRevoked {
        id,
        at,
    }]);
    env.tick(PERIOD);
    assert_eq!(env.fails(HEIR, "release", &id, Amount::zero()), Error::NotAttested);
    assert_eq!(env.balance(), Amount::from_ccd(1));
}

#[test]
fn re_attest_after_revoke_works_and_restarts_the_window() {
    let mut env = setup();
    let id = env.add_item(ItemKind::Ccd);
    env.deposit(id, 1_000_000);
    env.open_challenge();
    env.attest(id, HEIR);
    env.tick(Duration::from_minutes(1));
    env.ok(EXECUTOR, "revokeAttestation", &id);
    env.attest(id, HEIR_TWO);
    let new_at = env.chain.block_time();
    assert_eq!(env.item(id).attestation.unwrap().at, new_at);
    // The first attestation's window would have ended here; the new one has not.
    env.tick(Duration::from_minutes(1));
    assert_eq!(env.fails(HEIR_TWO, "release", &id, Amount::zero()), Error::ChallengeNotElapsed);
    env.tick(Duration::from_minutes(1));
    let before = env.available(HEIR_TWO);
    env.ok(STRANGER, "release", &id);
    assert_eq!(env.available(HEIR_TWO), before + Amount::from_ccd(1));
}

// Balance invariant

/// Small deterministic generator, so the sequences are reproducible.
struct Lcg(u64);
impl Lcg {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        self.0 >> 33
    }
    fn below(&mut self, n: u64) -> u64 { self.next() % n }
}

#[test]
fn contract_balance_equals_unreleased_item_amounts() {
    for seed in 1..=12u64 {
        let mut rng = Lcg(seed);
        let mut env = setup();
        let n = 2 + rng.below(4) as u32;
        let mut ids: Vec<ItemId> = (0..n)
            .map(|i| env.add_item(if i % 3 == 2 { ItemKind::OffChain } else { ItemKind::Ccd }))
            .collect();
        let mut ccd_ids: Vec<ItemId> =
            ids.iter().copied().filter(|id| env.item(*id).kind == ItemKind::Ccd).collect();
        let device = key(40 + seed as u8);
        env.set_key(Some(&device));

        // Rounds of deposits and withdrawals while Active, then a challenge
        // with some releases, then the owner checks in and the cycle repeats.
        for _round in 0..3 {
            for _ in 0..12 {
                let open: Vec<ItemId> =
                    ccd_ids.iter().copied().filter(|id| !env.item(*id).released).collect();
                if open.is_empty() {
                    break;
                }
                if rng.below(4) == 0 {
                    // A batch: funds some open CCD items, updates one, and
                    // sometimes adds a funded CCD item.
                    let mut ops = Vec::new();
                    let mut total = 0u64;
                    for _ in 0..(1 + rng.below(3)) {
                        let id = open[rng.below(open.len() as u64) as usize];
                        let micro = 1 + rng.below(2_000_000);
                        total += micro;
                        ops.push(ItemOp::Fund {
                            id,
                            amount: Amount::from_micro_ccd(micro),
                        });
                    }
                    ops.push(ItemOp::Update {
                        id:                 open[0],
                        nominee_commitment: COMMITMENT,
                        sealed_hash:        HashSha2256([rng.below(255) as u8; 32]),
                    });
                    let add = rng.below(2) == 0 && env.view().items.len() < 20;
                    if add {
                        let micro = rng.below(3_000_000);
                        total += micro;
                        ops.push(ItemOp::Add {
                            kind:               ItemKind::Ccd,
                            nominee_commitment: COMMITMENT,
                            sealed_hash:        SEALED,
                            amount:             Amount::from_micro_ccd(micro),
                        });
                    }
                    let created = env.edit_ok(&ops, Amount::from_micro_ccd(total));
                    ids.extend(&created);
                    ccd_ids.extend(&created);
                    env.assert_balance_invariant();
                }
                if rng.below(4) == 0 {
                    // A heartbeat in the middle of the sequence: succeeds until
                    // the streak cap, and never moves CCD either way.
                    match env.heartbeat(&device) {
                        Ok(_) => {}
                        Err(e) => assert_eq!(err_of(&e), Error::StreakCapReached),
                    }
                    env.assert_balance_invariant();
                }
                let id = open[rng.below(open.len() as u64) as usize];
                if rng.below(3) < 2 {
                    env.deposit(id, 1 + rng.below(5_000_000));
                } else {
                    let held = env.item(id).amount.micro_ccd();
                    if held > 0 {
                        env.ok(OWNER, "withdraw", &WithdrawParams {
                            id,
                            amount: Amount::from_micro_ccd(1 + rng.below(held)),
                        });
                    }
                }
                env.assert_balance_invariant();
            }

            env.open_challenge();
            env.assert_balance_invariant();
            assert_eq!(env.heartbeat_err(&device), Error::WrongStatus);
            let unreleased: Vec<ItemId> =
                ids.iter().copied().filter(|id| !env.item(*id).released).collect();
            for id in &unreleased {
                if rng.below(2) == 0 {
                    env.attest(*id, if rng.below(2) == 0 { HEIR } else { HEIR_TWO });
                }
            }
            env.tick(PERIOD);
            for id in &unreleased {
                if env.item(*id).attestation.is_some() && rng.below(3) > 0 {
                    env.ok(STRANGER, "release", id);
                    env.assert_balance_invariant();
                }
            }
            if env.view().status == Status::Settled {
                break;
            }
            env.ok(OWNER, "checkIn", &());
            env.assert_balance_invariant();
        }
        env.assert_balance_invariant();
    }
}

// Heartbeat

#[test]
fn init_rejects_streak_cap_outside_1_to_12() {
    let (mut chain, mod_ref) = new_chain();
    for cap in [0u32, 13, 100] {
        let params = InitParams {
            max_heartbeat_streak: cap,
            ..default_params()
        };
        let e = init_with(&mut chain, mod_ref, OWNER, &params).expect_err("must fail");
        assert_eq!(init_reject_code(&e), reject_code(Error::InvalidStreakCap));
    }
    for cap in [1u32, 12] {
        let params = InitParams {
            max_heartbeat_streak: cap,
            ..default_params()
        };
        init_with(&mut chain, mod_ref, OWNER, &params).expect("cap in range");
    }
}

#[test]
fn heartbeat_message_helper_matches_the_spec() {
    let contract = ContractAddress::new(12345, 6);
    let expiry = Timestamp::from_timestamp_millis(1_765_000_300_000);
    assert_eq!(heartbeat_message(contract, 7, expiry), spec_message(12345, 6, 7, expiry));
}

#[test]
fn valid_heartbeat_extends_last_checkin_and_increments_nonce_and_streak() {
    let mut env = setup();
    let id = env.add_item(ItemKind::Ccd);
    env.deposit(id, 3_000_000);
    let device = key(21);
    env.set_key(Some(&device));
    let before = env.view();
    assert_eq!(before.heartbeat_key, Some(public_key(&device)));
    assert_eq!((before.heartbeat_nonce, before.heartbeat_streak), (0, 0));
    assert_eq!(before.max_heartbeat_streak, STREAK);
    env.tick(Duration::from_minutes(2));
    let res = env.heartbeat(&device).expect("heartbeat");
    let now = env.chain.block_time();
    assert_eq!(events(&res), vec![Event::HeartbeatCheckedIn {
        at:     now,
        nonce:  0,
        streak: 1,
    }]);
    let after = env.view();
    assert_eq!(after.last_checkin, now);
    assert_eq!((after.heartbeat_nonce, after.heartbeat_streak), (1, 1));
    // Nothing else changed: items, key, settings, status and funds.
    assert_eq!(after.items, before.items);
    assert_eq!(after.heartbeat_key, before.heartbeat_key);
    assert_eq!(after.checkin_interval, before.checkin_interval);
    assert_eq!(after.challenge_period, before.challenge_period);
    assert_eq!(after.status, Status::Active);
    assert_eq!(env.balance(), Amount::from_ccd(3));
    // The extension is real: the challenge cannot open at the old deadline.
    env.tick(Duration::from_minutes(1));
    env.tick(MS);
    assert_eq!(env.fails(STRANGER, "openChallenge", &(), Amount::zero()), Error::IntervalNotElapsed);
}

#[test]
fn heartbeat_rejected_in_challenge_and_settled_and_challenge_stays_open() {
    let mut env = setup();
    let id = env.add_item(ItemKind::OffChain);
    let device = key(22);
    env.set_key(Some(&device));
    env.open_challenge();
    assert_eq!(env.heartbeat_err(&device), Error::WrongStatus);
    assert!(matches!(env.view().status, Status::Challenge { .. }));
    env.attest(id, HEIR);
    env.tick(PERIOD);
    env.ok(STRANGER, "release", &id);
    assert_eq!(env.view().status, Status::Settled);
    assert_eq!(env.heartbeat_err(&device), Error::WrongStatus);
    assert_eq!(env.view().heartbeat_nonce, 0);
}

#[test]
fn heartbeat_streak_cap_and_owner_check_in_resets_it() {
    let mut env = setup();
    let device = key(23);
    env.set_key(Some(&device));
    for streak in 1..=STREAK {
        env.tick(Duration::from_minutes(1));
        env.heartbeat(&device).expect("within cap");
        assert_eq!(env.view().heartbeat_streak, streak);
    }
    assert_eq!(env.heartbeat_err(&device), Error::StreakCapReached);
    env.ok(OWNER, "checkIn", &());
    assert_eq!(env.view().heartbeat_streak, 0);
    env.heartbeat(&device).expect("works again after wallet check-in");
    assert_eq!(env.view().heartbeat_streak, 1);
}

#[test]
fn heartbeat_replayed_or_skipped_nonce_rejected() {
    let mut env = setup();
    let device = key(24);
    env.set_key(Some(&device));
    let expiry = env.expiry();
    let first = sign(&device, env.contract, 0, expiry);
    env.send_heartbeat(0, expiry, first).expect("first heartbeat");
    let replay = env.send_heartbeat(0, expiry, first).expect_err("replay");
    assert_eq!(err_of(&replay), Error::BadNonce);
    let ahead = sign(&device, env.contract, 2, expiry);
    let skipped = env.send_heartbeat(2, expiry, ahead).expect_err("skipped nonce");
    assert_eq!(err_of(&skipped), Error::BadNonce);
    assert_eq!(env.view().heartbeat_nonce, 1);
}

#[test]
fn heartbeat_expired_signature_rejected() {
    let mut env = setup();
    let device = key(25);
    env.set_key(Some(&device));
    let expiry = env.chain.block_time().checked_add(Duration::from_minutes(1)).unwrap();
    let sig = sign(&device, env.contract, 0, expiry);
    env.tick(Duration::from_minutes(1)); // slot time == expiry: no longer before it
    assert_eq!(err_of(&env.send_heartbeat(0, expiry, sig).expect_err("expired")), Error::Expired);
    env.tick(MS);
    assert_eq!(err_of(&env.send_heartbeat(0, expiry, sig).expect_err("expired")), Error::Expired);
}

#[test]
fn heartbeat_signed_for_other_contract_index_or_subindex_rejected() {
    let (mut chain, mod_ref) = new_chain();
    let a = init_with(&mut chain, mod_ref, OWNER, &default_params()).expect("estate A");
    let b = init_with(&mut chain, mod_ref, OWNER, &default_params()).expect("estate B");
    let mut env = Env {
        chain,
        contract: a.contract_address,
    };
    let device = key(26);
    env.set_key(Some(&device));
    let expiry = env.expiry();
    let c = env.contract;
    for (index, subindex) in [(c.index + 1, c.subindex), (c.index, c.subindex + 1)] {
        let sig = sign_raw(&device, &spec_message(index, subindex, 0, expiry));
        let e = env.send_heartbeat(0, expiry, sig).expect_err("wrong contract");
        assert_eq!(err_of(&e), Error::BadSignature);
    }
    // A real second estate exists at another index; its signature is refused here.
    assert_ne!(b.contract_address, c);
    let sig_b = sign(&device, b.contract_address, 0, expiry);
    assert_eq!(err_of(&env.send_heartbeat(0, expiry, sig_b).expect_err("estate B")), Error::BadSignature);
    env.send_heartbeat(0, expiry, sign(&device, c, 0, expiry)).expect("own signature works");
}

#[test]
fn heartbeat_by_cleared_or_replaced_key_rejected() {
    let mut env = setup();
    let old = key(27);
    let new = key(28);
    env.set_key(Some(&old));
    env.heartbeat(&old).expect("old key works while set");
    env.set_key(None);
    assert_eq!(env.view().heartbeat_key, None);
    assert_eq!(env.heartbeat_err(&old), Error::HeartbeatNotSet);
    env.set_key(Some(&old));
    env.set_key(Some(&new));
    assert_eq!(env.view().heartbeat_nonce, 1, "nonce is not reset by setHeartbeatKey");
    assert_eq!(env.heartbeat_err(&old), Error::BadSignature);
    env.heartbeat(&new).expect("new key works");
}

#[test]
fn heartbeat_tampered_signature_rejected() {
    let mut env = setup();
    let device = key(29);
    env.set_key(Some(&device));
    let expiry = env.expiry();
    let good = sign(&device, env.contract, 0, expiry);
    for byte in [0usize, 31, 32, 63] {
        let mut bad = good;
        bad.0[byte] ^= 0x01;
        let e = env.send_heartbeat(0, expiry, bad).expect_err("tampered");
        assert_eq!(err_of(&e), Error::BadSignature);
    }
    // The same signature over a different expiry is also tampering.
    let later = expiry.checked_add(MS).unwrap();
    assert_eq!(err_of(&env.send_heartbeat(0, later, good).expect_err("wrong expiry")), Error::BadSignature);
    env.send_heartbeat(0, expiry, good).expect("untampered signature works");
}

/// One wallet signature: the key given at creation works for heartbeats at once.
#[test]
fn init_with_heartbeat_key_allows_heartbeats_without_set_heartbeat_key() {
    let (mut chain, mod_ref) = new_chain();
    let device = key(40);
    let params = InitParams {
        heartbeat_key: Some(public_key(&device)),
        ..default_params()
    };
    let init = init_with(&mut chain, mod_ref, OWNER, &params).expect("init");
    let logged: Vec<Event> = init.events.iter().map(|e| e.parse().expect("event")).collect();
    assert!(logged.iter().any(|e| matches!(e, Event::HeartbeatKeySet { key: Some(k) } if *k == public_key(&device))));
    let mut env = Env {
        chain,
        contract: init.contract_address,
    };
    let v = env.view();
    assert_eq!(v.heartbeat_key, Some(public_key(&device)));
    assert_eq!(v.heartbeat_nonce, 0);
    env.heartbeat(&device).expect("heartbeat with the key set at init");
    assert_eq!(env.view().heartbeat_nonce, 1);
    assert_eq!(env.view().heartbeat_streak, 1);
    // Another key is still refused.
    assert_eq!(env.heartbeat_err(&key(41)), Error::BadSignature);
}

#[test]
fn init_without_heartbeat_key_logs_nothing_and_needs_set_heartbeat_key() {
    let (mut chain, mod_ref) = new_chain();
    let init = init_with(&mut chain, mod_ref, OWNER, &default_params()).expect("init");
    assert!(init.events.is_empty());
    let mut env = Env {
        chain,
        contract: init.contract_address,
    };
    assert_eq!(env.view().heartbeat_key, None);
    assert_eq!(env.heartbeat_err(&key(42)), Error::HeartbeatNotSet);
}

#[test]
fn key_set_at_init_can_be_replaced_or_cleared_by_the_owner() {
    let (mut chain, mod_ref) = new_chain();
    let first = key(43);
    let params = InitParams {
        heartbeat_key: Some(public_key(&first)),
        ..default_params()
    };
    let init = init_with(&mut chain, mod_ref, OWNER, &params).expect("init");
    let mut env = Env {
        chain,
        contract: init.contract_address,
    };
    env.heartbeat(&first).expect("first key works");
    let second = key(44);
    env.set_key(Some(&second));
    assert_eq!(env.heartbeat_err(&first), Error::BadSignature);
    env.heartbeat(&second).expect("replacement works");
    env.set_key(None);
    assert_eq!(env.heartbeat_err(&second), Error::HeartbeatNotSet);
}

#[test]
fn heartbeat_with_no_key_set_rejected() {
    let mut env = setup();
    assert_eq!(env.heartbeat_err(&key(30)), Error::HeartbeatNotSet);
}

#[test]
fn set_heartbeat_key_owner_only_and_not_when_settled() {
    let mut env = setup();
    let id = env.add_item(ItemKind::OffChain);
    let pk = Some(public_key(&key(31)));
    for who in [EXECUTOR, HEIR, STRANGER] {
        assert_eq!(env.fails(who, "setHeartbeatKey", &pk, Amount::zero()), Error::NotOwner);
    }
    let res = env.call(OWNER, "setHeartbeatKey", &pk, Amount::zero()).expect("owner sets key");
    assert_eq!(events(&res), vec![Event::HeartbeatKeySet {
        key: pk,
    }]);
    // Allowed in Challenge, refused once Settled.
    env.open_challenge();
    env.ok(OWNER, "setHeartbeatKey", &None::<PublicKeyEd25519>);
    env.attest(id, HEIR);
    env.tick(PERIOD);
    env.ok(STRANGER, "release", &id);
    assert_eq!(env.fails(OWNER, "setHeartbeatKey", &pk, Amount::zero()), Error::WrongStatus);
}

#[test]
fn heartbeat_just_before_or_at_the_deadline_succeeds() {
    let mut env = setup();
    let device = key(32);
    env.set_key(Some(&device));
    env.tick(Duration::from_millis(INTERVAL.millis() - 1));
    env.heartbeat(&device).expect("just before the deadline");
    env.tick(INTERVAL); // exactly at the new deadline
    env.heartbeat(&device).expect("at the deadline");
}

#[test]
fn heartbeat_just_after_the_deadline_rejected_while_still_active() {
    let mut env = setup();
    let device = key(33);
    env.set_key(Some(&device));
    env.tick(INTERVAL);
    env.tick(MS);
    assert_eq!(env.view().status, Status::Active, "nobody has opened the challenge yet");
    assert_eq!(env.heartbeat_err(&device), Error::CheckinOverdue);
    assert_eq!(env.view().heartbeat_nonce, 0);
    // The owner's wallet check-in still works after the deadline.
    env.ok(OWNER, "checkIn", &());
    env.heartbeat(&device).expect("on time again");
}

/// Bound: with a stolen key used at every opportunity, the challenge opens no
/// later than one millisecond after the original deadline plus
/// `max_heartbeat_streak` times `checkin_interval` (openChallenge needs slot
/// time strictly after the deadline). The thief never moves funds.
#[test]
fn stolen_heartbeat_key_delay_is_bounded() {
    for cap in [1u32, 2, 5, 12] {
        let (mut chain, mod_ref) = new_chain();
        let params = InitParams {
            max_heartbeat_streak: cap,
            ..default_params()
        };
        let init = init_with(&mut chain, mod_ref, OWNER, &params).expect("init");
        let mut env = Env {
            chain,
            contract: init.contract_address,
        };
        let id = env.add_item(ItemKind::Ccd);
        env.deposit(id, 9_000_000);
        let stolen = key(34);
        env.set_key(Some(&stolen));
        let start = env.view().last_checkin;
        let original_deadline = start.checked_add(INTERVAL).unwrap();
        let bound = Duration::from_millis(INTERVAL.millis() * u64::from(cap));
        let latest_open = original_deadline.checked_add(bound).unwrap().checked_add(MS).unwrap();

        // The thief waits until the last allowed moment each time. The loop is
        // bounded so a missing cap fails the test instead of hanging it.
        let mut accepted = 0u32;
        loop {
            assert!(accepted <= cap, "cap {cap}: heartbeat accepted beyond the streak cap");
            let deadline = env.view().last_checkin.checked_add(INTERVAL).unwrap();
            let now = env.chain.block_time();
            if now < deadline {
                env.tick(Duration::from_millis(deadline.timestamp_millis() - now.timestamp_millis()));
            }
            match env.heartbeat(&stolen) {
                Ok(_) => {
                    accepted += 1;
                    continue;
                }
                Err(e) => {
                    assert_eq!(err_of(&e), Error::StreakCapReached);
                    break;
                }
            }
        }
        assert_eq!(accepted, cap);
        assert_eq!(env.view().heartbeat_streak, cap);
        // One millisecond late is already refused.
        env.tick(MS);
        assert_eq!(env.heartbeat_err(&stolen), Error::CheckinOverdue);
        env.ok(STRANGER, "openChallenge", &());
        let opened_at = env.chain.block_time();
        assert!(opened_at <= latest_open, "cap {cap}: opened {opened_at:?} after bound {latest_open:?}");
        assert_eq!(opened_at, latest_open, "the thief used every opportunity");
        assert_eq!(env.heartbeat_err(&stolen), Error::WrongStatus);
        assert_eq!(env.balance(), Amount::from_ccd(9), "the thief moved nothing");
    }
}

// Batch edits

fn add_op(kind: ItemKind, ccd_micro: u64) -> ItemOp {
    ItemOp::Add {
        kind,
        nominee_commitment: COMMITMENT,
        sealed_hash: SEALED,
        amount: Amount::from_micro_ccd(ccd_micro),
    }
}

fn update_op(id: ItemId, seed: u8) -> ItemOp {
    ItemOp::Update {
        id,
        nominee_commitment: HashSha2256([seed; 32]),
        sealed_hash: HashSha2256([seed.wrapping_add(1); 32]),
    }
}

fn fund_op(id: ItemId, ccd_micro: u64) -> ItemOp {
    ItemOp::Fund {
        id,
        amount: Amount::from_micro_ccd(ccd_micro),
    }
}

/// A snapshot of everything a batch could change.
fn snapshot(env: &Env) -> (ViewState, Amount) { (env.view(), env.balance()) }

#[test]
fn batch_matches_the_same_ops_done_one_by_one() {
    let ops = vec![
        add_op(ItemKind::Ccd, 5_000_000),
        add_op(ItemKind::OffChain, 0),
        add_op(ItemKind::Ccd, 0),
        update_op(0, 50),
        fund_op(2, 3_000_000),
        update_op(1, 60),
        fund_op(0, 1_000_000),
    ];
    let mut batch = setup();
    let res = batch.edit(OWNER, &ops, Amount::from_ccd(9)).expect("batch");
    let created: Vec<ItemId> = res.parse_return_value().expect("ids");
    let batch_events = events(&res);

    let mut single = setup();
    let mut single_events = Vec::new();
    let add = |env: &mut Env, kind: ItemKind, ev: &mut Vec<Event>| -> ItemId {
        let res = env
            .call(OWNER, "addItem", &AddItemParams {
                kind,
                nominee_commitment: COMMITMENT,
                sealed_hash: SEALED,
            }, Amount::zero())
            .expect("addItem");
        ev.extend(events(&res));
        res.parse_return_value().expect("id")
    };
    let a = add(&mut single, ItemKind::Ccd, &mut single_events);
    let dep = single.call(OWNER, "deposit", &a, Amount::from_ccd(5)).expect("deposit");
    single_events.extend(events(&dep));
    let b = add(&mut single, ItemKind::OffChain, &mut single_events);
    let c = add(&mut single, ItemKind::Ccd, &mut single_events);
    let res = single.call(OWNER, "updateItem", &UpdateItemParams {
        id: a,
        nominee_commitment: HashSha2256([50; 32]),
        sealed_hash: HashSha2256([51; 32]),
    }, Amount::zero()).expect("update");
    single_events.extend(events(&res));
    let res = single.call(OWNER, "deposit", &c, Amount::from_ccd(3)).expect("deposit");
    single_events.extend(events(&res));
    let res = single.call(OWNER, "updateItem", &UpdateItemParams {
        id: b,
        nominee_commitment: HashSha2256([60; 32]),
        sealed_hash: HashSha2256([61; 32]),
    }, Amount::zero()).expect("update");
    single_events.extend(events(&res));
    let res = single.call(OWNER, "deposit", &a, Amount::from_ccd(1)).expect("deposit");
    single_events.extend(events(&res));

    assert_eq!(created, vec![a, b, c]);
    assert_eq!(batch.view(), single.view());
    assert_eq!(batch.balance(), Amount::from_ccd(9));
    assert_eq!(single.balance(), Amount::from_ccd(9));
    assert_eq!(batch_events, single_events, "every op logs what its single entrypoint logs");
    batch.assert_balance_invariant();
}

#[test]
fn batch_with_attached_ccd_above_or_below_the_sum_rejected() {
    let mut env = setup();
    let id = env.add_item(ItemKind::Ccd);
    env.deposit(id, 1_000_000);
    let ops = vec![add_op(ItemKind::Ccd, 2_000_000), fund_op(id, 3_000_000)];
    let before = snapshot(&env);
    for attached in [4_999_999u64, 5_000_001, 0, 10_000_000] {
        assert_eq!(
            env.edit_err(OWNER, &ops, Amount::from_micro_ccd(attached)),
            Error::AmountMismatch
        );
        assert_eq!(snapshot(&env), before, "nothing changed");
    }
    // An Update-only batch must attach nothing.
    assert_eq!(env.edit_err(OWNER, &vec![update_op(id, 1)], Amount::from_micro_ccd(1)), Error::AmountMismatch);
    env.edit_ok(&ops, Amount::from_ccd(5));
}

#[test]
fn one_bad_op_in_the_middle_rejects_the_whole_batch() {
    let mut env = setup();
    let released = env.add_item(ItemKind::Ccd);
    let open = env.add_item(ItemKind::Ccd);
    env.deposit(released, 1_000_000);
    env.deposit(open, 1_000_000);
    env.open_challenge();
    env.attest(released, HEIR);
    env.tick(PERIOD);
    env.ok(STRANGER, "release", &released);
    env.ok(OWNER, "checkIn", &()); // back to Active, `released` stays released
    let before = snapshot(&env);
    let cases: Vec<(ItemOp, u64, Error)> = vec![
        (fund_op(99, 1_000), 1_000, Error::ItemNotFound),
        (update_op(99, 3), 0, Error::ItemNotFound),
        (update_op(released, 3), 0, Error::AlreadyReleased),
        (fund_op(released, 1_000), 1_000, Error::AlreadyReleased),
        (add_op(ItemKind::OffChain, 1_000), 1_000, Error::NotCcdItem),
        (fund_op(open, 0), 0, Error::ZeroAmount),
    ];
    for (bad, bad_amount, expected) in cases {
        let ops = vec![add_op(ItemKind::Ccd, 2_000_000), fund_op(open, 500_000), bad, add_op(ItemKind::OffChain, 0)];
        let attached = Amount::from_micro_ccd(2_500_000 + bad_amount);
        assert_eq!(env.edit_err(OWNER, &ops, attached), expected);
        assert_eq!(snapshot(&env), before, "nothing changed after {expected:?}");
    }
    // Funding an OffChain item that already exists is refused too.
    let off = env.edit_ok(&vec![add_op(ItemKind::OffChain, 0)], Amount::zero())[0];
    assert_eq!(env.edit_err(OWNER, &vec![fund_op(off, 1)], Amount::from_micro_ccd(1)), Error::NotCcdItem);
}

#[test]
fn batch_empty_non_owner_challenge_and_settled_rejected() {
    let mut env = setup();
    assert_eq!(env.edit_err(OWNER, &vec![], Amount::zero()), Error::EmptyBatch);
    let ops = vec![add_op(ItemKind::OffChain, 0)];
    for who in [EXECUTOR, HEIR, STRANGER] {
        assert_eq!(env.edit_err(who, &ops, Amount::zero()), Error::NotOwner);
    }
    let id = env.edit_ok(&ops, Amount::zero())[0];
    env.open_challenge();
    assert_eq!(env.edit_err(OWNER, &ops, Amount::zero()), Error::WrongStatus);
    env.attest(id, HEIR);
    env.tick(PERIOD);
    env.ok(STRANGER, "release", &id);
    assert_eq!(env.view().status, Status::Settled);
    assert_eq!(env.edit_err(OWNER, &ops, Amount::zero()), Error::WrongStatus);
}

#[test]
fn batch_enforces_max_items_and_max_batch_ops() {
    let mut env = setup();
    for _ in 0..(MAX_ITEMS - 4) {
        env.add_item(ItemKind::OffChain);
    }
    let before = snapshot(&env);
    let five: Vec<ItemOp> = (0..5).map(|_| add_op(ItemKind::OffChain, 0)).collect();
    assert_eq!(env.edit_err(OWNER, &five, Amount::zero()), Error::TooManyItems);
    assert_eq!(snapshot(&env), before);
    let four: Vec<ItemOp> = (0..4).map(|_| add_op(ItemKind::OffChain, 0)).collect();
    assert_eq!(env.edit_ok(&four, Amount::zero()).len(), 4);
    assert_eq!(env.view().items.len() as u32, MAX_ITEMS);

    let too_many: Vec<ItemOp> = (0..=MAX_BATCH_OPS).map(|i| update_op(i % MAX_ITEMS, 1)).collect();
    assert_eq!(env.edit_err(OWNER, &too_many, Amount::zero()), Error::BatchTooLarge);
    let full: Vec<ItemOp> = (0..MAX_BATCH_OPS).map(|i| update_op(i % MAX_ITEMS, 2)).collect();
    env.edit_ok(&full, Amount::zero());
}

#[test]
fn batch_returns_the_created_ids_in_order() {
    let mut env = setup();
    let first = env.add_item(ItemKind::OffChain);
    let ops = vec![
        add_op(ItemKind::Ccd, 1_000),
        update_op(first, 9),
        add_op(ItemKind::OffChain, 0),
        fund_op(first + 1, 1_000),
        add_op(ItemKind::Ccd, 0),
    ];
    let created = env.edit_ok(&ops, Amount::from_micro_ccd(2_000));
    assert_eq!(created, vec![first + 1, first + 2, first + 3]);
    for (id, kind) in [(first + 1, ItemKind::Ccd), (first + 2, ItemKind::OffChain), (first + 3, ItemKind::Ccd)] {
        assert_eq!(env.item(id).kind, kind);
    }
    assert_eq!(env.item(first + 1).amount, Amount::from_micro_ccd(2_000));
    assert_eq!(env.view().items.len(), 4);
}

/// The heaviest full batch (64 funded Adds: 64 inserts and 128 events) fits
/// with a wide margin. Prints the measured energy.
#[test]
fn full_batch_energy_fits() {
    let mut env = setup();
    let ops: Vec<ItemOp> = (0..MAX_BATCH_OPS).map(|_| add_op(ItemKind::Ccd, 1_000_000)).collect();
    let param_size = to_bytes(&ops).len();
    let res = env
        .edit(OWNER, &ops, Amount::from_ccd(u64::from(MAX_BATCH_OPS)))
        .expect("full batch succeeds");
    let used = res.energy_used.energy;
    println!("full batch: {MAX_BATCH_OPS} funded Adds, parameter {param_size} bytes, energy {used} NRG");
    assert_eq!(events(&res).len() as u32, 2 * MAX_BATCH_OPS);
    assert!(param_size <= 65_535, "parameter fits the protocol 5+ limit");
    assert!(used < 300_000, "full batch must stay far below the 3,000,000 NRG block limit, used {used}");
    env.assert_balance_invariant();
}

// Executor recovery: setExecutors and takeOver.

const NOTARY: AccountAddress = AccountAddress([6u8; 32]);

fn executors(executor: AccountAddress, backup: Option<AccountAddress>) -> ExecutorsParams {
    ExecutorsParams {
        executor,
        backup_executor: backup,
    }
}

/// A setup with NOTARY, an account of its own, named as the backup executor.
fn setup_with_backup() -> Env {
    let mut env = setup();
    env.chain.create_account(Account::new(NOTARY, INITIAL_BALANCE));
    env.ok(OWNER, "setExecutors", &executors(EXECUTOR, Some(NOTARY)));
    env
}

#[test]
fn set_executors_is_owner_only_while_active_and_checked() {
    let mut env = setup();
    for who in [EXECUTOR, HEIR, STRANGER] {
        assert_eq!(env.fails(who, "setExecutors", &executors(HEIR, None), Amount::zero()), Error::NotOwner);
    }
    assert_eq!(env.fails(OWNER, "setExecutors", &executors(OWNER, None), Amount::zero()), Error::ExecutorIsOwner);
    assert_eq!(env.fails(OWNER, "setExecutors", &executors(EXECUTOR, Some(OWNER)), Amount::zero()), Error::InvalidExecutor);
    assert_eq!(env.fails(OWNER, "setExecutors", &executors(EXECUTOR, Some(EXECUTOR)), Amount::zero()), Error::InvalidExecutor);
    assert_eq!(env.view().backup_executor, None);

    let s = env.call(OWNER, "setExecutors", &executors(HEIR_TWO, Some(STRANGER)), Amount::zero()).expect("setExecutors");
    assert_eq!(events(&s), vec![Event::ExecutorsSet {
        executor:        HEIR_TWO,
        backup_executor: Some(STRANGER),
    }]);
    let v = env.view();
    assert_eq!((v.executor, v.backup_executor), (HEIR_TWO, Some(STRANGER)));
    // The old executor can no longer attest; the new one can.
    let id = env.add_item(ItemKind::OffChain);
    env.open_challenge();
    assert_eq!(env.fails(EXECUTOR, "attestClaim", &attest_params(id, HEIR), Amount::zero()), Error::NotExecutor);
    env.ok(HEIR_TWO, "attestClaim", &attest_params(id, HEIR));
    // Not while claims are open.
    assert_eq!(env.fails(OWNER, "setExecutors", &executors(EXECUTOR, None), Amount::zero()), Error::WrongStatus);
}

#[test]
fn take_over_only_by_the_backup_only_after_the_executor_went_quiet() {
    let mut env = setup_with_backup();
    let a = env.add_item(ItemKind::Ccd);
    env.deposit(a, 1_000);
    let b = env.add_item(ItemKind::OffChain);
    // Not while Active.
    assert_eq!(env.fails(NOTARY, "takeOver", &(), Amount::zero()), Error::WrongStatus);
    env.open_challenge();
    // The executor attests one item, then goes quiet.
    env.tick(PERIOD);
    env.attest(a, HEIR);
    let wait = Duration::from_millis(PERIOD.millis() * TAKEOVER_PERIODS);
    env.tick(wait.checked_sub(MS).unwrap());
    // One millisecond early, counted from the last attestation, not the opening.
    assert_eq!(env.fails(NOTARY, "takeOver", &(), Amount::zero()), Error::TakeOverTooEarly);
    env.tick(MS);
    for who in [OWNER, EXECUTOR, HEIR, STRANGER] {
        assert_eq!(env.fails(who, "takeOver", &(), Amount::zero()), Error::NotBackupExecutor);
    }
    let s = env.call(NOTARY, "takeOver", &(), Amount::zero()).expect("takeOver");
    assert!(matches!(events(&s)[..], [Event::ExecutorTakenOver { executor: NOTARY, .. }]));
    let v = env.view();
    assert_eq!((v.executor, v.backup_executor), (NOTARY, None));
    // The backup now attests what was left; the old executor cannot.
    assert_eq!(env.fails(EXECUTOR, "attestClaim", &attest_params(b, HEIR_TWO), Amount::zero()), Error::NotExecutor);
    env.ok(NOTARY, "attestClaim", &attest_params(b, HEIR_TWO));
    // The earlier attestation still pays its heir.
    let before = env.available(HEIR);
    env.ok(STRANGER, "release", &a);
    assert_eq!(env.available(HEIR), before + Amount::from_micro_ccd(1_000));
    // It cannot take over twice.
    assert_eq!(env.fails(NOTARY, "takeOver", &(), Amount::zero()), Error::NotBackupExecutor);
    env.assert_balance_invariant();
}

#[test]
fn take_over_counts_from_the_opening_when_nothing_was_attested_and_the_owner_still_wins() {
    let mut env = setup_with_backup();
    let a = env.add_item(ItemKind::Ccd);
    env.deposit(a, 500);
    env.open_challenge();
    let wait = Duration::from_millis(PERIOD.millis() * TAKEOVER_PERIODS);
    env.tick(wait.checked_sub(MS).unwrap());
    assert_eq!(env.fails(NOTARY, "takeOver", &(), Amount::zero()), Error::TakeOverTooEarly);
    env.tick(MS);
    env.ok(NOTARY, "takeOver", &());
    env.ok(NOTARY, "attestClaim", &attest_params(a, HEIR));
    // The owner checks in: the backup's attestation is voided like any other.
    env.ok(OWNER, "checkIn", &());
    assert_eq!(env.item(a).attestation, None);
    assert_eq!(env.view().status, Status::Active);
}

#[test]
fn take_over_without_a_backup_is_refused() {
    let mut env = setup();
    env.add_item(ItemKind::OffChain);
    env.open_challenge();
    env.tick(Duration::from_millis(PERIOD.millis() * TAKEOVER_PERIODS * 2));
    assert_eq!(env.fails(STRANGER, "takeOver", &(), Amount::zero()), Error::NotBackupExecutor);
}

#[test]
fn a_pinging_executor_keeps_its_place_while_heirs_are_slow() {
    let mut env = setup_with_backup();
    let a = env.add_item(ItemKind::Ccd);
    env.deposit(a, 700);
    env.open_challenge();
    let wait = Duration::from_millis(PERIOD.millis() * TAKEOVER_PERIODS);
    // No heir comes forward, but Balcon pings every two periods.
    for _ in 0..4 {
        env.tick(Duration::from_millis(PERIOD.millis() * 2));
        let s = env.call(EXECUTOR, "executorPing", &(), Amount::zero()).expect("executorPing");
        assert!(matches!(events(&s)[..], [Event::ExecutorPinged { .. }]));
        assert_eq!(env.fails(NOTARY, "takeOver", &(), Amount::zero()), Error::TakeOverTooEarly);
    }
    assert_eq!(env.view().executor_seen, env.chain.block_time());
    // Then it stops: the backup may take over a full window after the last ping, not before.
    env.tick(wait.checked_sub(MS).unwrap());
    assert_eq!(env.fails(NOTARY, "takeOver", &(), Amount::zero()), Error::TakeOverTooEarly);
    env.tick(MS);
    env.ok(NOTARY, "takeOver", &());
    assert_eq!(env.view().executor, NOTARY);
}

#[test]
fn executor_ping_is_executor_only_and_only_while_claims_are_open() {
    let mut env = setup_with_backup();
    env.add_item(ItemKind::OffChain);
    assert_eq!(env.fails(EXECUTOR, "executorPing", &(), Amount::zero()), Error::WrongStatus);
    env.open_challenge();
    for who in [OWNER, NOTARY, HEIR, STRANGER] {
        assert_eq!(env.fails(who, "executorPing", &(), Amount::zero()), Error::NotExecutor);
    }
    env.ok(EXECUTOR, "executorPing", &());
}
