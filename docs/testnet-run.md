# Full testnet run

Concordium testnet. Explorer: https://testnet.ccdscan.io (the testnet address Concordium's official Agent Registry service gives).
Demo timings: check-in every 3 minutes, waiting period 2 minutes, two one-tap check-ins in a row. Times are UTC.

## Run 1: setup, check-ins and the agent opening claims

The owner in run 1 is the team's own testnet account (`3rYvVn…`), the same account that owns agent 1978 in the Agent Registry. Run 2 uses a separate owner and heir, each with their own account and identity.

The valuables contract of this run: [`<13283,0>`](https://testnet.ccdscan.io/?dcount=1&dentity=contract&dcontractAddressIndex=13283&dcontractAddressSubIndex=0) on testnet.ccdscan.io. Every row below was read back from the explorer.

| # | Step | Who | Transaction |
| --- | --- | --- | --- |
| 1 | Module deployed, reference `ff5c83834963b2a6c80d3192459c4c8fe31532bcd2016596aff07bc0d946252f` | Executor | `f7c8dc0e290f3ea098136ca2b2f3fff0ead2be8a73b90c1e7eb77b6dd825a8da` |
| 2 | Setup and first year paid with x402: 1,500 CCD to the executor, memo `balcon-passkey:` plus the passkey challenge hash, which also linked the passkey | Owner | `719e324820222500a14621d15072b864d660ec8f3f3230a1bb611d920ad6bef3` |
| 3 | Valuables contract created, number 13283. Not sponsored: the sponsored request did not go through and the app fell back to the owner's wallet paying the fee, as it is built to | Owner | `c8fe11af1bbbc19db78c43c21992a37fd90e44af0964894231ea488943e73137` |
| 4 | Valuables saved with one `editItems` (sponsored): Demo CCD, holding 10 CCD | Owner | `ed11e034ee6a7e0e559822db684fb725d0e3c3167862e1e9a832aa329ccaaee2` |
| 5 | One-tap check-in, signed by the device key | Owner's device | `e30ad17b2f5c81b5686eedda9fba8e58dd4cf30764a76e2b9d875eb206acdc15` |
| 6 | Check-in deadline 16:20:49 UTC passed; Balcon's agent opened claims on its own at 16:21:11 UTC (`openChallenge`) | Balcon's agent | `3f2fe69b31adbe7c35b6abfa62b5f2719e88269239bb3439650ea17ecf51f757` |
| 7 | Agent Registry: agent 1978 registered, Verified badge `JyP9XQ1VyQ8dYhJ51Hg2x` | Balcon | `012b782adb16ba386deed2ea6e60ec050f4acc0f627bcb9be662ff50032644d7` |
| 8 | Agent Registry: setAgentWallet for agent 1978 | Balcon | `d7570a2ac25c90aa7eca24b6c18c2a109f7d9cfa20949b622ab6aab3d7ec6215` |
| 9 | Heir's claim, release and handover plan | Heir, Balcon | Run 2 below, on a second contract |
| 10 | Agent Registry: setAgentURI for agent 1978, anchoring the card's hash `3275fcde02c2164903d3bb6033cd00dc4652f6d766c562be13c4c421eec83290`; the badge check passes. A later setAgentURI replaced this hash with the current card's (`docs/agent-registration.md`) | Balcon | `922ccf04e761fc1e64fa35133f99473b483701085f1623a8a3eef4970c9bbde4` |

## Run 2: an heir's claim, from proof to handover plan

8 Dec 2026. A second owner and an heir, each with their own testnet account and a Concordium testnet identity from the Test identity provider. Fake data only: the heir's document number is `BLC204242`. The heir's proofs are verifiable presentations V1, built with `@concordium/web-sdk` from the heir's account credential, from a test script kept outside the repository (it reads the throwaway heir's key from a local file), in the same form the Concordium Wallet sends; no wallet app was used in this run. The owner signed their own transactions in this run, so they were not sponsored.

The valuables contract of this run: [`<13329,0>`](https://testnet.ccdscan.io/?dcount=1&dentity=contract&dcontractAddressIndex=13329&dcontractAddressSubIndex=0) on testnet.ccdscan.io. Every row below was read back from the explorer.

| # | Time (UTC) | Step | Who | Transaction |
| --- | --- | --- | --- | --- |
| 1 | 10:54:55 | Setup and first year paid with x402: 1,500 CCD to the executor, memo `balcon-passkey:` plus the passkey challenge hash | Owner | `7be032b89dbc24694f64b842a87753c1cae9a6840d9afd490a634123df411cbd` |
| 2 | 10:57:03 | Valuables contract created, number 13329 | Owner | `5395e3151e086c740a0fca4f45723d6c0091d982550a7f712654e836e9a5bc89` |
| 3 | 10:57:33 | Demo CCD saved, holding 10 CCD, for the heir with document number `BLC204242`, with a sealed note | Owner | `722c172adcdb1003ffe9987ccdfe94453b6b2486e40e0472c80e43cd91ac49d0` |
| 4 | 11:00:45 | Check-in deadline 11:00:03 passed; Balcon's agent opened claims on its own (`openChallenge`) | Balcon's agent | `e469fed7bfa57ba88fb87c19fccbb942dc83f8ee5fb7ecd2b7373f45d219edb2` |
| 5 | 11:00:57 | Demo CCD: the heir's proof request anchored | Balcon's agent | `fe9f7091c05aae2bbb18d36bef391c496dcac653458abc0995e8848ceafa450a` |
| 6 | 11:01:05 | Demo CCD: the checked proof recorded (verification audit record) | Balcon's agent | `6af097f2dc80aab87e228f2d336bf294a8230dfe2cc9aa5471c84f71731f80b8` |
| 7 | 11:01:11 | Demo CCD: claim attested | Balcon's agent | `1dc52d83cb9a1e1a473211e929f59b4c6b4a54143ab6e9f70df7d4bf222ec332` |
| 8 | 11:01:21 | The owner checked in while claims were open: the claim was cancelled and the contract went back to active (owner wins) | Owner | `7041013318b43ac474657af05125e61281c9b41817eaa83338926b6cbade682b` |
| 9 | 11:01:37 | Demo gold saved, held elsewhere, for a different document number (`XQ7781230`), with a sealed note | Owner | `f91086897797a8bf1bab595b12e021177110014c29ee5e4bb2260d551fc38daf` |
| 10 | 11:04:43 | No check-in; deadline 11:04:21 passed and the agent opened claims again | Balcon's agent | `b0229f73b8cb91e676f64713f16d3532aabeeb662392f7e335cb24e79072661e` |
| 11 | 11:04:57 | Demo gold: the heir's proof request anchored. Their document number did not match, so the claim was refused (`no-match`) and nothing was attested | Balcon's agent | `74808d2dc0312078d843aab815f7e6b974ed9d46e5c5ac28b7fa5510160e92fe` |
| 12 | 11:05:07 | Demo CCD: the heir's second proof request anchored | Balcon's agent | `b8fd02fec3db658f487184e045c32aac26f10644aa8c8d64586aba5827fe132c` |
| 13 | 11:05:15 | Demo CCD: the checked proof recorded | Balcon's agent | `2096cadaa74a9e31a524746f4ee175aec4b1debf4cbdd14b99bb6003e9855bff` |
| 14 | 11:05:21 | Demo CCD: claim attested | Balcon's agent | `cf03a54a66962148ea38660ab6f71b1427e8f51551c7421b8b3558ab9f9add5e` |
| 15 | 11:07:43 | After the 2-minute wait the agent released Demo CCD: 10 CCD paid to the heir's account `4Hy22umgt8oedZuXvUABzBeJRvkj8X5mtrBJ4czqmqn3TSif78` | Balcon's agent | `1fe381ce610e98b67957af0dbb9da4ddb466678b29923f180a02a7e4dae84b08` |
| 16 | 11:08 | The heir opened their handover plan; its log entry was anchored with `register_data` | Balcon's agent | `056ae65eea7123abd789324b87603912dc1711f839e5f98600025a4c030b58de` |

## Run 3: the backup executor takes over

9 Dec 2026, on the current module `e26c71e7fadda0cc970b7df1b509921bd4c0ad3ccf444a9be5b0ec76c93a1acc` (release [`contract-1a20682`](https://github.com/UEddy/Balcon/releases/tag/contract-1a20682), deployed in transaction `0e313893a95adb2527641d715e942ec725c40e4f10ce38039cf36261111eea42`, which read back as that reference). Four separate testnet accounts, each with a Concordium testnet identity from the Test identity provider: the owner, an executor standing in for Balcon after it stops, the owner's backup and the heir. The executor is a throwaway account, not Balcon's, so Balcon's own agent does not ping this estate. Demo timings: check-in every minute, waiting period 1 minute, so the backup may take over 4 minutes after the executor's last sign of life. The heir's commitment is a real salted commitment to their testnet document number; no proof check runs in this run (that is run 2), the backup attests directly. The transactions were sent from a script kept outside the repository, through Concordium's testnet wallet-proxy, and each was read back finalized from it.

The valuables contract of this run: [`<13345,0>`](https://testnet.ccdscan.io/?dcount=1&dentity=contract&dcontractAddressIndex=13345&dcontractAddressSubIndex=0) on testnet.ccdscan.io.

| # | Time (UTC) | Step | Who | Transaction |
| --- | --- | --- | --- | --- |
| 1 | 06:53:21 | Valuables contract created, number 13345, with the stand-in executor | Owner | `076fcfa5de799eb5bce4b1cf127b2a1e9ed7881327d34ac89561c181d6390f3c` |
| 2 | 06:53:29 | 5 CCD saved for the heir (`editItems`) | Owner | `08d760962c49e2961c5106b167496b2597766aa609f1350d5ab332bfcbb98e96` |
| 3 | 06:53:36 | Backup named (`setExecutors`) | Owner | `cfbbc75ce8de99b4c9bfe6a827dcac30451bae0e08ab8b67c88cd718241a51ed` |
| 4 | 06:54:59 | The deadline passed: claims opened (`openChallenge`) | Heir | `8e81387cb4bf9c2b742f85ffc518e4571147b4101a37cc5ceb93c678846c4680` |
| 5 | 06:55:27 | The executor's sign of life (`executorPing`) | Executor | `f1cbb33f84c9ea4c9cb6ca48eb50a3155032221ebb00dbad75c14bec2f8a1d51` |
| 6 | 06:55:34 | The backup tried to take over too early: rejected by the contract with reason -33, `TakeOverTooEarly` | Backup | `f0672e9cc59f36b402ec3c6a5222d0fddc69bf103a9c0e6ef01a2c26e602b983` |
| 7 | 07:00:03 | Four waiting periods after the ping, with nothing from the executor: the backup took over (`takeOver`) | Backup | `581bcda9065e5a930025eaffc8d052521fe6ccaf455a06ab3e881d43832cc5a4` |
| 8 | 07:00:10 | The backup, now the executor, attested the heir (`attestClaim`) | Backup | `568397f7322e6a7864eb78769ccec065240de5e2871a0643e7803c26e9563665` |
| 9 | 07:01:33 | After the waiting period, released: 5 CCD paid to the heir's account `4Hy22umgt8oedZuXvUABzBeJRvkj8X5mtrBJ4czqmqn3TSif78` | Heir | `2d12c88ad4530e7dfb1fc41ba896a79410760e74d3ced3c3562f1487e27afc76` |

Not in this run: the salt escrow (`saltEscrow.js`), tested in code (`services/backend/test/escrow.test.ts`), and the backup's own agent calling `takeOver`, which run 6 shows with Balcon's live agent as the backup. An earlier attempt created contract 13344 and stopped on a bug in the script before any other transaction; it holds nothing.

## Run 4: another agent asks Balcon, and pays over x402

9 Dec 2026, against the live site and backend. The caller is not an independent operator: its account `38d7gA2HSPsfZpvhyvi7HVY8aK9d8Sshjkk59apvDPMhHkEwzG` is the team's own testnet account, the one that deployed the current module. It registered a demo caller agent in the Agent Registry, with its own Agent Card ([`docs/a2a-caller/agent-card.json`](a2a-caller/agent-card.json), served from a pinned commit) and its own Verified by Concordium badge `JyP9UhVt9th1697QYLXzF` (agent 2091; `GET https://agent-registry-mcp.concordium.com/v1/check-badge/JyP9UhVt9th1697QYLXzF` answers `badge_valid: true`). It then called Balcon's claim-status skill (docs/a2a.md) for contract 13329, the way `services/backend/src/a2aDemo.ts` does, through Concordium's testnet wallet-proxy instead of a gRPC node.

| # | Time (UTC) | Step | Who | Transaction |
| --- | --- | --- | --- | --- |
| 1 | 07:21:11 | Demo caller registered as agent 2091 (`CIS-8004.register`) | Caller's owner | `5bd907c29f6059e602543ae56b82f4b49fa2e131486e935033d1db94c9c75d87` |
| 2 | 07:21 | Its card, now carrying its badge, pinned on-chain (`CIS-8004.setAgentURI`, hash `b1c369f550fade04c0d776a1d4a1db5fb56bc4ca514626a87bb3133b9d54c09b`) | Caller's owner | `b28544143da197e536411efd75282e2e8fcb0e4803aeebc68f3c17e0d978c120` |
| 3 | 07:22 | Balcon answered `402` with its terms (1 CCD to the executor, memo `balcon-a2a:JyP9UhVt9th1697QYLXzF:13329.0`); the caller's wallet paid them | Caller's wallet | `4fa3a26fe44d9abac9cc439b234a7c82498003ee445007e276f45b49066d419e` |

With that payment Balcon answered `200`: claims `open`, valuable 0 `released`, valuable 1 `open`, and `paymentTx` the hash above. The same payment shown again was refused with `402 already-used`. The answer is row 5 (`a2a-status`) of the agent's public log, `GET /api/agent/log`. The first try, made a minute after registration and before the card carried its badge, was refused with `403 badge-not-verified`, as it should be.

## Run 5: the agent decides when to open claims

9 Dec 2026, against the live site and backend, with Balcon's own executor and its language model (`openai/gpt-oss-120b` on Groq). Contract 13346 was created from the first module `ff5c83834963b2a6c80d3192459c4c8fe31532bcd2016596aff07bc0d946252f`, not the current one: the live backend still named that module when this run started. The open-or-grace decision is in the backend, not the contract, so it is the same on both. The owner from run 2 created contract [`<13346,0>`](https://testnet.ccdscan.io/?dcount=1&dentity=contract&dcontractAddressIndex=13346&dcontractAddressSubIndex=0) with Balcon as executor, check-in every 8 minutes and a waiting period of 2 minutes, so the agent may allow at most 2 minutes of grace after the deadline. After saving a valuable the owner signed one ordinary transfer, which is not a check-in, and then missed the deadline. Times are when each transaction was read back finalized, or the log row's own time.

| # | Time (UTC) | Step | Who | Transaction or log row |
| --- | --- | --- | --- | --- |
| 1 | 07:23:23 | Valuables contract created, number 13346, executor Balcon | Owner | `295b6714854133bf556a7730dee14377591002e7d53562cf87c18b122403af17` |
| 2 | 07:23:46 | 1 CCD saved for the heir, with a sealed note, after the salt and note went through Balcon's API with the owner's passkey | Owner | `783e1b0bf167ca1c202c27d7249af6b61d403ac0196477339bf1d001b7a09891` |
| 3 | 07:25:12 | The owner signed an ordinary transfer: a sign of life that is not a check-in | Owner | `e38bd174766d85f8c4e89806f81b3be6c8a4c9c9a8378dbb38b86448fd91cbbb` |
| 4 | 07:31:54 | Deadline passed. The model decided **grace**: "Owner signed on-chain recently, so a short grace period is reasonable." Inputs: 0.34 minutes overdue, 1.66 left, owner signed on-chain since checking in | Balcon's agent | log row 6 (`open-decision`) |
| 5 | 07:32:25 | **Grace** again (0.84 minutes overdue, 1.16 left, second look) | Balcon's agent | log row 7 |
| 6 | 07:32:55 | **Grace** again (1.38 minutes overdue, 0.62 left, third look) | Balcon's agent | log row 8 |
| 7 | 07:33:53 | The most grace the code allows ran out: claims opened by rule (`openChallenge`) | Balcon's agent | `85eb0c2f430a80e8cd897c04031424ae4e06359d8e8454825eb16acc044d91c6`, log row 9 |
| 8 | 07:34:31 | The owner checked in during the waiting period: every claim cancelled | Owner | `3f96f0cd6078352afdf84aada81ff315baacd2d165d2b580f7efc2ae9b3e312d` |
| 9 | 07:42:49 | The owner then missed the next deadline with no sign of life since checking in. The model decided **open** at once, without waiting for the grace it could still give (0.21 minutes overdue, 1.79 left): "No on-chain activity and no telegram warning, so open claims." | Balcon's agent | log row 10 (`open-decision`) |
| 10 | 07:42:53 | Claims opened (`openChallenge`) | Balcon's agent | `127c5744773a5dfbe84d60f831b166ea1a0573753abce6ddae9f5439550202d3`, log row 11 |

Each decision's record (inputs, action, reason, model) is served with the log, `GET https://trybalcon.vercel.app/api/agent/log?from=6`, and hashes to the row's output hash. Log rows from 5 on are anchored on-chain with the next `register_data` anchor of the log head (`GET /api/agent/log/anchors`); the 9 Dec morning anchor covers rows up to 4. In each decision the model chose what the fixed rule would have chosen (grace only if the owner signed on-chain since checking in); the run shows the model deciding within its bounds, not the model overruling the rule. (Run 10 below is the first time it chose differently.)

Log row 4 (`open-claims` on contract 13334) is from a contract set up on 8 Dec for an heir claim through the Concordium Wallet app: its deadline passed and Balcon's agent opened claims the same day, 8 Dec at 16:09 UTC. That wallet claim is run 11, below.

## Run 6: Balcon's own agent takes over as backup, checks a real proof and releases

9 Dec 2026, on the current module `e26c71e7fadda0cc970b7df1b509921bd4c0ad3ccf444a9be5b0ec76c93a1acc`, against the live site and backend, which by then named that module (`GET /api/config`). Here Balcon plays the other side of run 3: the owner from run 2 made a stand-in account the executor and named Balcon's live executor `4rEDDR5GGbEbZu5x4PcW6ZYrHtK7rCB5mXLqRpaQeVHWHwQhSU` as the backup. Check-in every 2 minutes, waiting period 1 minute. The owner saved the valuable through Balcon's API with their passkey, so Balcon held the heir's salt from the start; the salt escrow between two backends (`saltEscrow.js`) is still tested only in code. No script sent Balcon's transactions: its agent loop did, on its own timer.

| # | Time (UTC) | Step | Who | Transaction or log row |
| --- | --- | --- | --- | --- |
| 1 | 07:52:51 | Valuables contract created, number [13347](https://testnet.ccdscan.io/?dcount=1&dentity=contract&dcontractAddressIndex=13347&dcontractAddressSubIndex=0), from module `e26c71e7…`, executor the stand-in `4DksPUiU89uCwf9C7mxSwLkbKD2HAFeBcLRmC3sozCjtQi6Ldx` | Owner | `bff31685017fb0dfadddb039f38c8c00ce3584247a7e61f0e613e2df5462ddf0` |
| 2 | 07:53 | Balcon named as backup executor (`setExecutors`) | Owner | `3f343657e2322a89afefde0cc11153b9114acf7a3905d02799337fa67b0e9ec9` |
| 3 | 07:53 | 5 CCD saved for the heir, salt and sealed note through Balcon's API | Owner | `10579c65a4ef837876b614f37d6704c979d5be0136839d274da50014d3763b7a` |
| 4 | 07:55:04 | Deadline passed: claims opened (`openChallenge`) | Stand-in executor | `468095c7bcf615f1dd1150c1e9effe62fec5ab431540878dd10673200d0ffefc` |
| 5 | 07:55:22 | The stand-in's last sign of life (`executorPing`); after this it sends nothing | Stand-in executor | `13213b3596cb7bfb345173ab2e3acbdee4958df2dbeed7d30f6fd59b40a62d53` |
| 6 | 07:59:53 | Four waiting periods of silence: Balcon's agent took over by itself (`takeOver`, `takeOverWhenQuiet`) | Balcon's agent | `aaa40c1fd47dad47a507433198932f275efc9766c6d7ef866777a4d2f3fb5b23`, log row 12 (`take-over`) |
| 7 | 08:00:31 | The heir asked to claim; Balcon anchored the proof request (`register_data`) | Balcon | `2b6f42d129ca6fedc026c457791a28f21f1becd282d0177c7df6d3275c17fbb0` |
| 8 | 08:00:39 | Balcon checked the heir's verifiable presentation V1 against the salted commitment and anchored the audit record | Balcon | `608c257865ade6204ae1ce6f7862e3104582d2d63913047e3155eee52f7f68c8` |
| 9 | 08:00:45 | Balcon, now the executor, attested the heir (`attestClaim`) | Balcon | `a04d7271edc0880748e28ead198f9af32eaedbf303b1fc55c7dcd5e9c88eeb0b` |
| 10 | 08:01:53 | After the waiting period Balcon released 5 CCD to the heir's account `4Hy22umgt8oedZuXvUABzBeJRvkj8X5mtrBJ4czqmqn3TSif78` | Balcon's agent | `39fa88d0d7b2146129ab4d174f8bcb635bf59da3d12592c97b87fd1629dca3ac` |

The heir's presentation was built from the heir's testnet credential with `@concordium/web-sdk` by a script kept outside the repository, as in run 2, not by the Concordium Wallet app.

One fault showed: six seconds after the release, Balcon's agent sent an `executorPing` that the contract refused with -6 (`WrongStatus`), because the release had just settled the contract (`8b31e87ce2e5c8eaf7fa1f2baf1934755d7fe5560433bdc485fe64920ca3245a`, a fee of 5.89 CCD). The ping loop had read the contract before the release finalized. The fix: the agent now simulates each `executorPing` and `takeOver` on the last finalized block first, in the same queue as its other transactions, and sends nothing the contract would refuse (`services/backend/src/node.ts`). The fix needs the backend redeployed to take effect live.

## Run 7: a longer grace window

9 Dec 2026, live, on the current module. The owner created contract [13348](https://testnet.ccdscan.io/?dcount=1&dentity=contract&dcontractAddressIndex=13348&dcontractAddressSubIndex=0) (`f82e8a2f35839cdd57555769984dabff6ea62e394557c638d2aaf65a5e9fe8b8`) with Balcon as executor, check-in every 20 minutes and a waiting period of 5 minutes, so up to 5 minutes of grace and a look every minute. They saved 1 CCD for the heir (`784933a1e139139d14951a4ce0f92ee2aec1dd54680d2f77cec751203d6cb9ec`), signed one ordinary transfer (`591b331b824d42fd3bbdb6223a96e45c777eb9e4564d22e360fae843136380f0`), then missed the deadline (08:16:47).

| # | Time (UTC) | Decision | Inputs | Log row |
| --- | --- | --- | --- | --- |
| 1 | 08:16:50 | **Grace**: "Owner signed on-chain recently and is only a few seconds overdue, so a short grace period is reasonable." | 0.04 minutes overdue, 4.96 left | 13 |
| 2 | 08:18:20 | **Grace**: "Owner signed on-chain recently, so give more time." | 1.54 overdue, 3.46 left, one look so far | 14 |
| 3 | 08:19:20 | **Grace** | 2.54 overdue, 2.46 left, two looks | 15 |
| 4 | 08:20:20 | **Grace**: "Owner signed on-chain after check-in and still has grace minutes left, so give more time." | 3.54 overdue, 1.46 left, three looks | 16 |
| 5 | 08:21:53 | The cap ran out: claims opened by rule (`openChallenge`) | | `cb1f094cd5df5597e3daa1f9f8cfa86284bdabf4bfc36a938789e4a986822604`, row 17 |

Across runs 5 and 7 the model made nine decisions and each matched the fixed rule: grace while the owner had signed on-chain, open at once when they had not. The prompt also asks it to weigh how long it has already waited; with a sign of life it used all the grace allowed. Up to run 9 the logs showed a model that reasons within bounds and agrees with the rule. Run 10 is the first time it did not.

## Run 8: the heir declines, the backup heir receives

9 Dec 2026, live, on contract 13348 from run 7, whose claims Balcon's agent had opened. The owner named, for its one valuable, a backup heir (the fourth testnet account, `4DksPUiU89uCwf9C7mxSwLkbKD2HAFeBcLRmC3sozCjtQi6Ldx`, by a salted commitment to their testnet document number) through Balcon's API with their passkey. In real use the owner sets this at setup; here it was set after claims opened, which the backend allows while the owner's paid year runs. Both proofs are verifiable presentations V1 built from each person's testnet credential by a script kept outside the repository.

| # | Time (UTC) | Step | Who | Transaction or log row |
| --- | --- | --- | --- | --- |
| 1 | 08:26:27 | The owner's "if they decline" record (backup heir, by commitment) anchored (`register_data`) | Balcon | `0339110c61456e24b323dba9aa6718eb61bde2057bfdcbe83908aaf2cb1f4e18` |
| 2 | 08:26:33 | The heir asked to decline; Balcon anchored a decline proof request | Balcon | `2ae77b11032f135e3c13c6ba99853e382d745249e6ab92e2620872233496ae73` |
| 3 | 08:26:41 | Balcon checked the heir's proof and anchored the audit record | Balcon | `e96a51efa58777db15225a0dbacde77be89062705e1511b2430270b3de2bbdfb` |
| 4 | 08:26:47 | The decline anchored, naming the fallback record it follows | Balcon | `2d6da42b6fb71fa1f7f9803684a0c1174fcc99787d4e12ba70408cedbb2c1a76`, log row 18 (`decline`) |
| 5 | 08:27:11 | The backup heir proved their ID against the fallback commitment; Balcon attested them (`attestClaim`) | Balcon | request `02ec4d5d20a9bb958d2739d18ab5bf454f253f32c35260719628b18b6bea72cc`, audit `eae18edb571786ba96598596b363ebfb9e1aa0acd79d0f9b75340c23259f3e7b`, attest `f49a0d8e96db238c2335697cf1278e03e7c35f618cd74494283f69d7628a8484` |
| 6 | 08:32:23 | After the 5-minute waiting period Balcon released 1 CCD to the backup heir | Balcon's agent | `54eb0eb45fccf94e31fa108fccccf0de258ff371fb1950e7b210cb70a62ffc62` |

Six seconds later the live backend repeated run 6's fault, an `executorPing` refused with -6 (`170b34af558b88fe42695d2dd7532f7256c8af1d1947cde12a54df817bac1a06`); the fix (a free simulation before each ping or takeover, `node.ts`) was deployed later on 9 Dec.

The same morning the heir from run 6 opened their handover on contract 13347: the handover plan, a completion notice (log row 19, `paperwork`) and one heir chat answer (log row 20, `heir-chat`), each from the model with its output's SHA-256 in the public log. The completion notice printed "5 CCD CCD" because the model wrote the unit after the amount's placeholder; `fill` now drops a repeated unit (`services/backend/src/handover.ts`, test in `handover.test.ts`).

## Run 9: the reminder agent, live, with the owner on Telegram

9 Dec 2026, live, on the current module. The owner created contract [13349](https://testnet.ccdscan.io/?dcount=1&dentity=contract&dcontractAddressIndex=13349&dcontractAddressSubIndex=0) (`ddf15e097158167bff137b7ffa407d7261f5f599391b1b7ce8b419f91c3f8e9e`, 08:34:39) with Balcon as executor, check-in every 12 minutes and a waiting period of 3 minutes, saved 1 CCD for the heir (`ca037202479ee01c4263361c1377b1bc98103cbf31eee284cba3b8a55b2d9827`, 08:34:53), and linked a real Telegram account as the owner's through Balcon's bot (the one-time link from `POST /api/estates/13349/0/telegram/owner-link`, Start pressed in Telegram at about 08:43). The owner then did nothing.

| # | Time (UTC) | Decision | Inputs | Log row |
| --- | --- | --- | --- | --- |
| 1 | 08:44 | Liveness agent: **remind**, "The period is almost finished and the owner has not shown on-chain activity, so a reminder is needed." Balcon's bot sent the reminder on Telegram. | 80% of the period gone, 2.42 minutes left, no on-chain sign | 21 (`liveness-decision`) |
| 2 | 08:47 | Open-or-grace: **grace**, "Owner signed on-chain and was warned on Telegram, so a short grace is reasonable." | 0.42 minutes overdue, 2.58 left, signed on-chain, warned on Telegram | 22 |
| 3 | 08:48 | **Grace** | 1.42 overdue, 1.58 left | 23 |
| 4 | 08:49 | **Grace** | 2.42 overdue, 0.58 left | 24 |
| 5 | 08:50:17 | The cap ran out: claims opened by rule (`openChallenge`) | | `0d18f44f1dfcea0f221b3730285e0e3e9022900e79b0d53c6dbf5f06335ecd4e`, row 25 |

The two agents disagreed about one input. The open-or-grace agent counted the owner's valuable save at 08:34:53 as signing on-chain since checking in, because it noted the owner's nonce as soon as Balcon knew the contract; the reminder agent started counting only when the owner linked Telegram, after that save, so it saw no sign. Both read the chain correctly from different starting points. The reminder agent now takes the same starting point as the open-or-grace agent when there is one (`sharedBaseline` in `livenessAgent.ts`, tests in `livenessAgent.test.ts` and `openDecision.test.ts`); this was deployed later on 9 Dec, before run 10.

## Run 10: the model gives a late owner grace the rule would not

9 Dec 2026, live, after the deploy that gives the open-or-grace model one more input: how late this owner checked in over the last few periods, as a fraction of the period (`pastCheckinFractions`). The fixed rule ignores it. The owner created contract [13350](https://testnet.ccdscan.io/?dcount=1&dentity=contract&dcontractAddressIndex=13350&dcontractAddressSubIndex=0) (`776e319a25365f655470afce37872d31d0080e0b506326f7dc6c7b39cbfecbc2`, 09:18:45) with Balcon as executor, check-in every 8 minutes and a waiting period of 2 minutes, and saved 1 CCD for the heir (`2bfb36d9da3094dda6fbd28304a421d7a8381cd5c0926326d68ababec7a84144`). They then checked in three times at about 90% of each period (`0ef749a931d1f53d5fa6177fa62a4f8e1f2fcb67a185369df53e611d4924aee3`, `5e8757aa15cf8ad2be169b041fd87f2803a35161e38f1db0df245e5cbf676b68`, `202acddcdb8da3685be5fc69038e7f4c3c4ebc407846a73c328adfb3c767f987`, the last at 09:41:01) and stopped. They signed nothing else, so the rule would have opened claims at the first look.

| # | Time (UTC) | Decision | Inputs | Log row |
| --- | --- | --- | --- | --- |
| 1 | 09:49:14 | **Grace**: "Owner often checks in close to the deadline and has no recent on-chain activity, so a short grace period is reasonable." The rule would have opened. | 0.11 minutes overdue, 1.89 left, no on-chain sign, past check-ins at 94%, 92% and 92% of the period | 33 |
| 2 | 09:49:44 | **Grace**: "Owner repeatedly checks in near the deadline and is only slightly overdue, so a brief grace is reasonable." | 0.61 overdue, 1.39 left, one look so far | 34 |
| 3 | 09:50:44 | **Open**: "Owner has no recent on-chain activity or telegram warning, grace time is almost exhausted after multiple extensions, so claims should be opened." | 1.61 overdue, 0.39 left, two looks | 35 |
| 4 | 09:50:47 | Claims opened (`openChallenge`) | | `3f2ac5b764e752880734ece26afc5d662da09e3f499279a2d3e6da8479933f38`, row 36 |

The model departed from the rule once it had a signal the rule does not read, and only inside the bounds: the most grace is a quarter of the period, after which claims open whatever it says. Here it chose to open itself, 23 seconds before the cap. What it cost the heir was about 100 seconds; what it bought a habitually late owner was the same.

Two other things the executor account shows from this window. At 09:18:17 Balcon sent an `executorPing` to 13349 that was refused with -6 (`9d9916492c2f944c392b9c2c909f2a789827699218752be5fe5ae74726ceb6ef`, about 6.0 CCD): the owner's transaction moving the executor off Balcon landed four seconds earlier, after Balcon's dry run had passed. A dry run cannot close that race, only narrow it; the ping on an estate with no backup is gone since the deploy before run 11. At 09:33:47 Balcon opened claims on 13349 again (`b5019532000f80163c0ae541b93ba4e20fb6a9e623d32d609f3e0e8e0713e0bc`, log row 32), as anyone may once an owner is overdue: it was no longer the executor, but still knew the contract.

## Run 11: an heir claims with the Concordium Wallet app on a phone

9 Dec 2026, live, on contract [13334](https://testnet.ccdscan.io/?dcount=1&dentity=contract&dcontractAddressIndex=13334&dcontractAddressSubIndex=0), set up on 8 Dec from the first module `ff5c8383…` with Balcon as executor: check-in every 3 minutes, waiting period 2 minutes, two valuables (10 CCD, and one held elsewhere), each for the heir's testnet document number by salted commitment. Its owner missed the deadline and Balcon's agent opened claims (log row 4). The heir then used trybalcon.vercel.app in a phone browser and the Concordium Wallet app on the same phone, with no browser extension: typed the claim number, chose "Claim this valuable", connected the Wallet app, and approved the proof request there.

| # | Time (UTC) | Step | Who | Transaction |
| --- | --- | --- | --- | --- |
| 1 | 10:01:58 | First try: Balcon anchored a proof request; the heir approved it with the wrong identity in the app (Identity 1), and Balcon refused the proof as not matching the owner's record (`no-match`) | Balcon | `98cf05776394…` (request) |
| 2 | 10:02:56 to 10:04:17 | Second try with the right identity: the proof passed and its audit record was anchored, but the request to Balcon failed before the claim was sent | Balcon | `ef3242a374f3…` (request), `878061edb970…` (audit) |
| 3 | 10:51:20 | After the fix and a deploy, third try: proof request anchored | Balcon | `b6e4b2c9304ef2b2334ad229bc6b27162fbe5902bf9281d74c8a5edbdc8a289a` |
| 4 | 10:52:04 | The heir's proof checked, audit record anchored | Balcon | `ba4e1c36f16bf32e2b422ae0e4dfb5c396747e6458bb165de420e91311eccdfe` |
| 5 | 10:52:10 | Claim attested on-chain (`attestClaim`), payout account `3eSmTozcse7re2gG3WsuKvhwTJTjtqwMNCzRTZXMJnCFz1BLEF` taken from the proof | Balcon | `a1eaad8c98c5d5c97d58a37ea41907b7c060118c380e5393f23d06711e4729b1` |
| 6 | 10:54:20 | After the 2-minute waiting period Balcon's agent released 10 CCD to that account | Balcon's agent | `ea65baa269a0839e0fc73e7e41bd7ec3b6aedc777429e09733cfd530f92ae631` |

A proof request at 10:50:00 (`ca75fa945f3f…`) was started and not answered. The heir's page showed the three transactions of steps 3 to 5 as the claim was confirmed.

What failed in step 2, from the backend's log: `POST /api/claims/complete failed: Deadline exceeded after 15.000s`. The SDK's wait for finalization listens to a stream of finalized blocks, and that stream carried the client's 15-second call deadline; the audit record took a little over 15 seconds to finalize, so the request failed three seconds before it landed and the claim was never sent. Balcon now waits by asking for the transaction's status every two seconds, up to two minutes (`waitFinalized` in `services/backend/src/node.ts`, tests in `node.test.ts`). The same log showed three fee reservations retried every 30 seconds because the node answered "Internal error" for their transactions; once expired they now settle from the sender's nonce (`spendCap.ts`, test in `spendCap.test.ts`). The heir page also showed the bare code `internal` for the failure; it now reads as a sentence. These fixes were deployed before the third try, which is how it went through. Which backend release runs now is served at `GET /api/config` (`release`, the CI release tag `backend-<commit>`) and shown in the live check on /judges.

## Run 12: the valuable held elsewhere

9 Dec 2026, live, on contract 13334 from run 11, by the same heir and phone. Valuable 2 of 2 is held elsewhere (`OffChain`): the contract holds no CCD for it, only the heir's commitment and the hash of the owner's sealed note. Its release hands the heir the note and the handover plan, not a transfer.

| # | Time (UTC) | Step | Who | Transaction |
| --- | --- | --- | --- | --- |
| 1 | 12:06:34 | Proof request anchored | Balcon | `b8d8a86dc25155f920ed27d88aa45b1495c5fb01eef37a10fe7e9661ef034dd9` |
| 2 | 12:06:56 | The heir's proof from the Concordium Wallet app checked, audit record anchored | Balcon | `86ddb3137ff9879e1910e41ac8b45ea2be80d558a2fa802eada670fdb941c314` |
| 3 | 12:07:02 | Claim attested to the account behind the proof, `3eSmTozcse7re2gG3WsuKvhwTJTjtqwMNCzRTZXMJnCFz1BLEF` | Balcon | `f1e2d87aa303a594bc3f24dae736178c2fec025aff87949698abbd62bfb0dd62` |
| 4 | 12:09:20 | After the 2-minute waiting period Balcon's agent released it: no CCD moves, the contract marks it handed over, and with both valuables released the contract is `Settled` | Balcon's agent | `18ced11e36ca3448a1dd0699c52d5e682ca6ab7bb18b003694575eb90c0bff33` |
| 5 | 12:55:34 | On the same phone, the heir opened the handover plan for Valuable 1 of 2 (the 10 CCD released in run 11): steps, a letter draft worded by the model from the kind of valuable only, the owner's demo note filled in on Balcon's server. Its first opening is logged on-chain | Balcon | `e661de5d4d0391b79cc68d9d17fa37b533c51ae57fc407837ffcc8f1e829c35e` |
| 6 | 13:46:28 | On a browser that did not hold Valuable 2's key, the heir pressed Open with my ID (deployed as `backend-9338895`) and Balcon anchored a fresh proof request | Balcon | `249e06fec153d3e655b4631d51b468a5d5323fb97849f016cec1806b92098222` |
| 7 | 13:47:08 | The proof's account matched the one the contract attested, so that browser got a new key and opened Valuable 2's handover plan: the owner's demo note, steps, a letter and paperwork drafts. Its first opening is logged on-chain | Balcon | `31ebbe352af9578a5910b44386e06dbb96c863c0cd7ee545c4fefe68c174a611` |

With the release, the heir's browser holds the access token for this valuable's handover plan and sealed note.

The recording of step 5 showed three faults, fixed on the branch: long addresses and transaction hashes ran past the edge of a phone screen (they now wrap), a note that ends with a full stop got a second one (the note is now quoted, `fill` in `handover.ts`), and the model's letter called the owner deceased and used the word estate, although Balcon knows only that check-ins stopped (the plan and paperwork prompts in `groq.ts` now forbid both). The recording of step 7 showed one more: the model put the owner's private note at the end of the letter, which is meant for the bank or holder. The letter is now filled with a blank in the note's place whatever the model writes (`handoverPlan` in `handover.ts`), and the prompt says so too.

## Every log row from 26 on

Rows 1 to 25 are described in runs 4 to 9 above. Rows 33 to 36 are run 10. The rest come from the two contracts after their runs, when Balcon still watched them: 13349 after its owner checked in and moved the executor off Balcon at 09:18 (`a78baf5c0406231e7856567b24d01faca3344277e48ad795040a192085162c18`, `4a21e63a5fb19287dae2d4946f5db9b0d75214809e09d8572859a38eda231286`), and 13350 after the same at 09:52 (`ffa0f31b28647b596d547bc8ba1904ff6e3dd3251dbf08727aac75cc2d804ee7`, `3408dd3b33b7c7fdefa62497e4d6ed5b07b2547653ba785feceda857bc01faf3`). Anyone may open claims once an owner is overdue, and Balcon still knew both contracts, so it kept deciding about them. That spent Balcon's fees on estates it no longer served and could have alarmed their heirs. Balcon now decides, reminds and opens claims only where it is the executor or the named backup (`servedBy` in `services/backend/src/autoOpen.ts`, test in `autoOpen.test.ts`); the heir's own Open claims button is unchanged. Each decision's inputs and reason are in the log's detail for that row; they are summarised here.

| Row | Time (UTC) | Contract | Decision | What it saw |
| --- | --- | --- | --- | --- |
| 26 | 09:21:13 | 13349 | Liveness: **wait**, "Only a small part of the period has passed and the owner has recent on-chain activity" | 25% of the period gone, the owner signed on-chain moments before, one past period at 200% (the deadline missed in run 9) |
| 27 | 09:22:43 | 13349 | Liveness: **wait** | 37.5% gone, signed on-chain 1.5 minutes before |
| 28 | 09:24:13 | 13349 | Liveness: **remind**, "the owner signed on-chain recently but has a history of late check-ins, so an early reminder is prudent" | 50% gone. The model reminded well before the 80% mark at which run 9's reminder came, because of the one late period |
| 29 to 31 | 09:30:44 to 09:32:43 | 13349 | Open-or-grace: **grace** three times, "Owner signed on-chain and was warned on Telegram" | Overdue 0.34 to 2.34 minutes; the executor move counted as signing on-chain since the check-in |
| 32 | 09:33:49 | 13349 | The cap ran out: claims opened (`openChallenge`, `b5019532000f80163c0ae541b93ba4e20fb6a9e623d32d609f3e0e8e0713e0bc`) | |
| 37, 38 | 10:00:14, 10:01:14 | 13350 | Open-or-grace: **grace** twice, "Owner repeatedly checks in near deadlines and has no recent on-chain activity" | No on-chain sign since the 09:52 check-in; past periods at 94%, 92%, 92% and 139% |
| 39 | 10:02:19 | 13350 | The cap ran out: claims opened (`openChallenge`, `3f42b390c406bbad020da2bacb23688eb3128c1877f949628c9ab945bfc7a631`) | |

Rows 26 to 28 are the only "wait" decisions so far: the liveness model waited twice while the period was young and the owner had just signed, then reminded early. In rows 37 and 38 the model again gave grace without an on-chain sign, as in run 10, and this time the cap, not the model, opened claims. The log head after row 39 is anchored in `f93c9561e244cda0859001436e45f705904faa91c144fe883d120a54bbbc46ae`.
