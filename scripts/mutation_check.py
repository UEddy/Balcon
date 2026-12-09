#!/usr/bin/env python3
"""Deliberate-break checks for balcon_estate.

Each mutation removes one safety rule from a copy of the contract and runs the
full test suite against it. The check passes only if every mutation makes at
least one test fail, which shows the tests guard that rule.
"""

import os
import shutil
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CRATE = os.path.join(ROOT, "contracts", "balcon_estate")

MUTATIONS = [
    (
        "heartbeat status check removed",
        "    let params: HeartbeatParams = ctx.parameter_cursor().get()?;\n"
        "    let now = ctx.metadata().slot_time();\n"
        "    let state = host.state_mut();\n"
        "    ensure_active(state)?;\n",
        "    let params: HeartbeatParams = ctx.parameter_cursor().get()?;\n"
        "    let now = ctx.metadata().slot_time();\n"
        "    let state = host.state_mut();\n",
    ),
    (
        "heartbeat streak check removed",
        "    ensure!(state.heartbeat_streak < state.max_heartbeat_streak, Error::StreakCapReached);\n",
        "",
    ),
    (
        "heartbeat overdue check removed",
        "    ensure!(now <= deadline, Error::CheckinOverdue);\n",
        "",
    ),
    (
        "batch amount-sum check skipped",
        "    ensure!(total == amount, Error::AmountMismatch);\n",
        "",
    ),
    (
        "init ignores the heartbeat key",
        "        heartbeat_key: params.heartbeat_key,\n",
        "        heartbeat_key: None,\n",
    ),
    (
        "release does not pay the heir",
        "        host.invoke_transfer(&heir, amount)?;\n",
        "        let _ = (&heir, amount);\n",
    ),
    (
        "check-in keeps attestations",
        "            item.attestation = None;\n            voided += 1;\n",
        "            voided += 1;\n",
    ),
    (
        "withdraw does not reduce the item",
        "        item.amount = item.amount.checked_sub(params.amount).ok_or(Error::InsufficientFunds)?;\n",
        "        let _ = item.amount.checked_sub(params.amount).ok_or(Error::InsufficientFunds)?;\n",
    ),
    (
        "take-over waiting time removed",
        "    ensure!(now >= allowed_at, Error::TakeOverTooEarly);\n",
        "",
    ),
    (
        "take-over sender check removed",
        "    ensure!(ctx.sender().matches_account(&backup), Error::NotBackupExecutor);\n",
        "",
    ),
    (
        "set-executors owner check removed",
        "    let params: ExecutorsParams = ctx.parameter_cursor().get()?;\n"
        "    let state = host.state_mut();\n"
        "    ensure_owner(ctx, state)?;\n",
        "    let params: ExecutorsParams = ctx.parameter_cursor().get()?;\n"
        "    let state = host.state_mut();\n",
    ),
    (
        "an attestation is not a sign of life",
        "    state.executor_seen = now;\n    logger.log(&Event::ClaimAttested {\n",
        "    logger.log(&Event::ClaimAttested {\n",
    ),
    (
        "executor ping does nothing",
        "    state.executor_seen = now;\n    logger.log(&Event::ExecutorPinged {\n",
        "    logger.log(&Event::ExecutorPinged {\n",
    ),
    (
        "executor ping open to anyone",
        "    let state = host.state_mut();\n    ensure_executor(ctx, state)?;\n    ensure_challenge(state)?;\n    state.executor_seen = now;\n",
        "    let state = host.state_mut();\n    ensure_challenge(state)?;\n    state.executor_seen = now;\n",
    ),
]


def main():
    target_dir = os.environ.get("CARGO_TARGET_DIR", os.path.join(CRATE, "target"))
    failures = 0
    with tempfile.TemporaryDirectory() as tmp:
        for name, old, new in MUTATIONS:
            work = os.path.join(tmp, "balcon_estate")
            shutil.rmtree(work, ignore_errors=True)
            shutil.copytree(
                CRATE, work, ignore=shutil.ignore_patterns("target", "concordium-out")
            )
            lib = os.path.join(work, "src", "lib.rs")
            src = open(lib, encoding="utf-8").read()
            if src.count(old) != 1:
                print(f"FAIL {name}: mutation target not found exactly once")
                failures += 1
                continue
            open(lib, "w", encoding="utf-8").write(src.replace(old, new))
            out = os.path.join(work, "concordium-out", "module.wasm.v1")
            try:
                proc = subprocess.run(
                    ["cargo", "concordium", "test", "--out", out],
                    cwd=work,
                    env={**os.environ, "CARGO_TARGET_DIR": target_dir},
                    capture_output=True,
                    text=True,
                    timeout=900,
                )
            except subprocess.TimeoutExpired:
                # A hang is not a clean failure: the tests must fail fast.
                print(f"FAIL {name}: tests hung instead of failing")
                failures += 1
                continue
            failed = sorted(
                line.split()[1]
                for line in proc.stdout.splitlines()
                if line.startswith("test ") and line.rstrip().endswith("FAILED")
            )
            if proc.returncode != 0 and failed:
                print(f"ok   {name}: caught by {', '.join(failed)}")
            else:
                print(f"FAIL {name}: no test failed")
                failures += 1
    if failures:
        print(f"{failures} mutation(s) not caught", file=sys.stderr)
        return 1
    print("Every mutation was caught")
    return 0


if __name__ == "__main__":
    sys.exit(main())
