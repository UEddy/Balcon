# Full testnet run

Concordium testnet. Explorer: https://testnet.ccdscan.io (the testnet address Concordium's official Agent Registry service gives).
Demo timings: check-in every 3 minutes, waiting period 2 minutes, two one-tap check-ins in a row. Times are UTC.

The valuables contract of this run: [`<13283,0>`](https://testnet.ccdscan.io/?dcount=1&dentity=contract&dcontractAddressIndex=13283&dcontractAddressSubIndex=0) on testnet.ccdscan.io. Every row below was read back from the explorer.

| # | Step | Who | Transaction |
| --- | --- | --- | --- |
| 1 | Module deployed, reference `ff5c83834963b2a6c80d3192459c4c8fe31532bcd2016596aff07bc0d946252f` | Executor | `f7c8dc0e290f3ea098136ca2b2f3fff0ead2be8a73b90c1e7eb77b6dd825a8da` |
| 2 | Setup and first year paid with x402: 1,500 CCD to the executor, memo `balcon-passkey:` plus the passkey challenge hash, which also linked the passkey | Owner | `719e324820222500a14621d15072b864d660ec8f3f3230a1bb611d920ad6bef3` |
| 3 | Valuables contract created, number 13283 (sponsored) | Owner | `c8fe11af1bbbc19db78c43c21992a37fd90e44af0964894231ea488943e73137` |
| 4 | Valuables saved with one `editItems` (sponsored): Demo CCD, holding 10 CCD | Owner | `ed11e034ee6a7e0e559822db684fb725d0e3c3167862e1e9a832aa329ccaaee2` |
| 5 | One-tap check-in, signed by the device key | Owner's device | `e30ad17b2f5c81b5686eedda9fba8e58dd4cf30764a76e2b9d875eb206acdc15` |
| 6 | Check-in deadline 16:20:49 UTC passed; Balcon's agent opened claims on its own at 16:21:11 UTC (`openChallenge`) | Balcon's agent | `3f2fe69b31adbe7c35b6abfa62b5f2719e88269239bb3439650ea17ecf51f757` |
| 7 | Agent Registry: agent 1978 registered, Verified badge `JyP9XQ1VyQ8dYhJ51Hg2x` | Balcon | `012b782adb16ba386deed2ea6e60ec050f4acc0f627bcb9be662ff50032644d7` |
| 8 | Agent Registry: setAgentWallet for agent 1978 | Balcon | `d7570a2ac25c90aa7eca24b6c18c2a109f7d9cfa20949b622ab6aab3d7ec6215` |
| 9 | Heir's proof request, claim, release and handover plan log | Heir, Balcon | Not run yet |
