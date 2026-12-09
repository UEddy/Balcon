# Registering Balcon in Concordium's Agent Registry (testnet)

On testnet, Balcon's executor is agent 1978 in the registry `<12802,0>`: `register` (`012b782adb16ba386deed2ea6e60ec050f4acc0f627bcb9be662ff50032644d7`) and `setAgentWallet` (`d7570a2ac25c90aa7eca24b6c18c2a109f7d9cfa20949b622ab6aab3d7ec6215`) and `setAgentURI` (`922ccf04e761fc1e64fa35133f99473b483701085f1623a8a3eef4970c9bbde4`, 8 Dec 2026 15:38:01 UTC) are done. The card carries the Verified badge `JyP9XQ1VyQ8dYhJ51Hg2x`, and Concordium's badge check for agent 1978 passes: `badge_valid: true`, no issues, status Active, and the served card's SHA-256 matches the on-chain `metadata_hash` `3275fcde02c2164903d3bb6033cd00dc4652f6d766c562be13c4c421eec83290`. On 9 Dec 2026 the card moved to version 1.1.0 with a second `setAgentURI` (`e464727e077d1cf0b46df711aab5443a6d11a6f211324957975722ba70c37642`, finalized, sent by the agent's owner from the Browser Wallet through https://trybalcon.vercel.app/agent); the badge check then passed again with no issues and the on-chain `metadata_hash` `6e2faf31db8f397dbab3c37cd7975878ab817f0f1bc46950b6bbe5b8662c678e`, the served card's SHA-256. Any later change to the card needs a new `setAgentURI` from your own wallet.

## Sources

Every address and step here comes from Concordium's own documentation and its Agent Registry service:

- How-to: https://docs.concordium.com/en/mainnet/how-to/integrations/agent-registry.html ("Register a native agent": build the card, host it, `build_register`, sign and submit, `verify_agent_card`).
- Agent Card format: https://docs.concordium.com/en/mainnet/technical-reference/agent-registry/agent-card.html (the hash is the SHA-256 of the raw served bytes; after any change to the card, `build_set_agent_uri` anchors the new hash).
- MCP service: https://docs.concordium.com/en/mainnet/technical-reference/agent-registry/mcp-service.html at `https://agent-registry-mcp.concordium.com/mcp` (builds sign-ready payloads, holds no keys; REST twins under `/v1/`).
- The service's `contract_info` for testnet: CIS-8004 registry `<12802,0>`, module `0e57473715d1c2a364fa626b8783688db32b7fac9d0e2fc97043da91e1a7d3eb`; CIS-8 `<12801,0>`; explorer `https://testnet.ccdscan.io`.

There is no official registration web page. The service builds the payload; you sign it. Balcon's page https://trybalcon.vercel.app/agent takes the service's JSON, refuses anything that is not testnet, not contract `<12802,0>` or not `register`, `setAgentURI` or `setAgentWallet`, re-encodes the parameter with the registry's own on-chain schema and checks it matches the service's bytes, then hands it to your Browser Wallet.

## What is already done (in this repository)

- The card: `apps/web/public/.well-known/agent-card.json`, served at https://trybalcon.vercel.app/.well-known/agent-card.json.
- Its SHA-256 as served: `apps/web/agent-card.sha256` (now `6e2faf31db8f397dbab3c37cd7975878ab817f0f1bc46950b6bbe5b8662c678e`, card version 1.1.0 with the claim-status and executor-recovery skills and the current module; the badge card before it was `3275fcde02c2164903d3bb6033cd00dc4652f6d766c562be13c4c421eec83290`). CI fails if the built file's hash differs.
- The executor's wallet proof tool: `services/backend/src/agentWallet.ts`, run on the droplet (step 7).

## Steps

| # | Where | Do | Result |
| --- | --- | --- | --- |
| 1 | PC terminal | Check the card is live and its hash matches (block A). | The hash printed equals `apps/web/agent-card.sha256`. |
| 2 | MCP client of your choice, connected to `https://agent-registry-mcp.concordium.com/mcp` | Call `build_register` with network `testnet`, `agent_uri` `https://trybalcon.vercel.app/.well-known/agent-card.json`, `metadata_hash_hex` from step 1, sender your own Browser Wallet account (not the Executor or Sponsor). | JSON with `receive_name` `CIS-8004.register`, `contract_address` `{12802, 0}`, `parameter_json`, `parameter_hex`, `suggested_energy`. |
| 3 | PC browser, Browser Wallet | Open https://trybalcon.vercel.app/agent, connect, paste the whole JSON, press Check, read the summary, press Send, approve. | A transaction hash. Record it in `docs/testnet-run.md`. |
| 4 | https://testnet.ccdscan.io | Open the transaction. | The minted agent `token_id` and its badge (token address). |
| 5 | Here (Claude) | Call `get_badge_json` (REST `GET /v1/get-badge-JSON/{badge}`), add its extension to `capabilities.extensions` and its entry to `registrations`, update `agent-card.sha256`, push to a branch. You open the PR, merge after CI, Vercel deploys. | The card now carries the badge; it has a new hash. |
| 6 | MCP client, then /agent | `build_set_agent_uri` with the badge, the same URL and the new hash; paste into /agent, send. | The on-chain hash matches the new card. Record the hash. |
| 7 | Droplet over SSH, then MCP client, then /agent | Run the wallet proof tool (block B) with the `token_id` and your account. It prints the signature and the parameter. Pass them to `build_set_agent_wallet`, paste the result into /agent, send before the deadline (30 minutes). | The executor account is the agent's payment wallet. Record the hash. |
| 8 | PC terminal | Verify (block C). | `match: true` and a passing badge check. |

Block A, on your PC:

```
curl -s https://trybalcon.vercel.app/.well-known/agent-card.json | sha256sum
```

Block B, on the droplet over SSH as root (replace the two values; the key stays in `/etc/balcon/backend.env` and is never printed):

```
systemd-run --wait --pipe --quiet -p User=balcon -p EnvironmentFile=/etc/balcon/backend.env -p WorkingDirectory=/opt/balcon/current/services/backend /opt/node/bin/node dist/agentWallet.js --token-id TOKEN_ID --owner YOUR_ACCOUNT_ADDRESS
```

Block C, on your PC (replace BADGE with the token address from step 4):

```
curl -s https://agent-registry-mcp.concordium.com/v1/verify-agent-card/BADGE
curl -s https://agent-registry-mcp.concordium.com/v1/check-badge/BADGE
```

## Checks before sending

- The registry page reads the registry's schema from the backend (`GET /api/registry/schema`), which reads it from the testnet node. Test it once after deploy: `curl -s https://trybalcon.vercel.app/api/registry/schema` must return `moduleSchemaBase64`. If it returns `no-schema`, stop and tell me.
- Owner of the agent: you, from your own wallet. The executor only becomes its payment wallet in step 7.
