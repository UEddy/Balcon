# Full testnet run

Concordium testnet. Explorer: https://testnet.ccdscan.io (the testnet address Concordium's official Agent Registry service gives).
Demo timings: check-in every 3 minutes, waiting period 2 minutes, two one-tap check-ins in a row.

| # | Step | Who | Transaction |
| --- | --- | --- | --- |
| 1 | Module deployed, reference `ff5c83834963b2a6c80d3192459c4c8fe31532bcd2016596aff07bc0d946252f` | Executor | `f7c8dc0e290f3ea098136ca2b2f3fff0ead2be8a73b90c1e7eb77b6dd825a8da` |
| 2 | Setup and first year paid with x402 | Owner | To add: the payment transaction is not recorded here yet |
| 3 | Valuables contract created, number 13283 (sponsored) | Owner | `c8fe11af1bbbc19db78c43c21992a37fd90e44af0964894231ea488943e73137` |
| 4 | Valuables saved (sponsored) | Owner | `ed11e034ee6a7e0e559822db684fb725d0e3c3167862e1e9a832aa329ccaaee2` |
| 5 | One-tap check-in, signed by the device key | Owner's device | `e30ad17b2f5c81b5686eedda9fba8e58dd4cf30764a76e2b9d875eb206acdc15` |
| 6 | Check-in deadline 17:20:49 passed; claims opened at 17:21:11 | Balcon's agent | To add |
| 7 | Agent Registry: agent 1978 registered, Verified badge `JyP9XQ1VyQ8dYhJ51Hg2x` | Balcon | `012b782adb16ba386deed2ea6e60ec050f4acc0f627bcb9be662ff50032644d7` |
| 8 | Agent Registry: setAgentWallet for agent 1978 | Balcon | `d7570a2ac25c90aa7eca24b6c18c2a109f7d9cfa20949b622ab6aab3d7ec6215` |
| 9 | Heir's proof request, claim, release and handover plan log | Heir, Balcon | Not run yet |
