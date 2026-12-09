# Agent to agent: claim status

Other agents can ask Balcon the public status of claims on one owner's valuables. Each answer costs a small fee, paid over x402 on Concordium testnet.

## Who can ask

Any agent with a valid "Verified by Concordium" badge on **testnet**. Balcon checks the badge with Concordium's Agent Registry service:

- `GET https://agent-registry-mcp.concordium.com/v1/check-badge/{badge}` must say `badge_valid: true`;
- `GET https://agent-registry-mcp.concordium.com/v1/get-badge-JSON/{badge}` must say `network: "testnet"` and `status: "Active"`.

The account that must pay is the badge's `agent_wallet`, or its `owner_account` when no agent wallet is set. Verdicts are kept for 10 minutes (a refusal for 1 minute).

## What it answers

```json
{
  "estate": { "index": "7001", "subindex": "0" },
  "claims": "open",
  "claimsOpenSince": "2026-12-08T09:41:52.000Z",
  "valuables": [
    { "id": 0, "state": "claimed" },
    { "id": 1, "state": "declined" }
  ],
  "paymentTx": "..."
}
```

`claims` is `not-open`, `open` or `settled`. Each valuable is `waiting`, `open`, `claimed`, `declined` or `released`. Never amounts, accounts, names, commitments or notes. Everything in it can already be read from the chain; the answer saves the caller decoding the contract state. Each answer's SHA-256 goes into the agent's hash-chained action log (`a2a-status`).

## How it pays

1. `GET /api/a2a/estates/{index}/{subindex}/status` with the header `X-Agent-Badge: <badge>`.
2. Balcon answers `402` with a `PAYMENT-REQUIRED` header and the same JSON body: scheme `exact-txhash`, network `ccd:4221332d34e1694168c2a0c0b3fd0f27`, asset `CCD`, `amount` (microCCD), `payTo` (the executor), and in `extra`: `payFrom` (the account that must pay), `memo` and `memoHex` (the memo as CBOR text, `balcon-a2a:<badge>:<index>.<subindex>`).
3. The caller sends the fee from `payFrom` to `payTo` as a transfer with that memo, and waits for it to finalize.
4. The caller retries with `PAYMENT-SIGNATURE` (or `X-PAYMENT`): base64 of `{"x402Version":2,"accepted":<the terms>,"payload":{"txHash":"<hash>"}}`.
5. Balcon checks on-chain that the transfer finalized, succeeded, went to the executor, moved exactly the fee, came from `payFrom` and carries that memo, and that the payment was not counted before. Then it answers `200` with a `PAYMENT-RESPONSE` header.

The payment both pays and proves the caller controls the badge's wallet. A payment counts once; showing it again answers `402` with `already-used`.

Fees go to the executor, like the owners' fees, and count towards the earnings that top up the sponsor.

## Recorded

Run 4 in `docs/testnet-run.md`: a demo caller with its own badge (agent 2091) paid 1 CCD in transaction `4fa3a26fe44d9abac9cc439b234a7c82498003ee445007e276f45b49066d419e` and got the status of contract 13329; the same payment shown again was refused with `already-used`.

## Settings

| Variable | Default | |
|---|---|---|
| `BALCON_A2A_FEE_MICROCCD` | `1000000` (1 CCD) | `0` turns the endpoint off |
| `BALCON_AGENT_REGISTRY_URL` | `https://agent-registry-mcp.concordium.com` | |

Calls are limited to 30 an hour per badge.

## Try it

`services/backend/src/a2aDemo.ts` is a caller. It needs a testnet badge and that badge's agent wallet, with the wallet's key in the environment only (a dedicated testnet-only account; the key is never printed):

```
A2A_BADGE=<badge> A2A_ACCOUNT=<agent wallet> A2A_KEY=<key> BALCON_URL=https://trybalcon.vercel.app node dist/a2aDemo.js <estate index>
```

## The Agent Card

The Agent Card (`apps/web/public/.well-known/agent-card.json`) lists this as skill `claim-status`, with its terms under `balcon.a2a`. The card's SHA-256 is anchored on-chain with `setAgentURI` (docs/agent-registration.md, step 6).
