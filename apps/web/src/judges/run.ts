/**
 * The recorded testnet run, as in docs/testnet-run.md. A row appears on
 * /judges once its transaction hash is filled in here.
 */
import type { COPY } from "../copy";

export type RunRef = keyof typeof COPY.judges.runSteps;

/** The current module: executor recovery (setExecutors, executorPing, takeOver). Run 3 uses it. */
export const MODULE_REF = "e26c71e7fadda0cc970b7df1b509921bd4c0ad3ccf444a9be5b0ec76c93a1acc";
export const MODULE_DEPLOY_TX = "0e313893a95adb2527641d715e942ec725c40e4f10ce38039cf36261111eea42";
export const CONTRACT_RELEASE_TAG = "contract-1a20682";
export const CONTRACT_RELEASE = `https://github.com/UEddy/Balcon/releases/tag/${CONTRACT_RELEASE_TAG}`;
/** The first module, which runs 1 and 2 used; its estates are still served. */
export const FIRST_MODULE_DEPLOY_TX = "f7c8dc0e290f3ea098136ca2b2f3fff0ead2be8a73b90c1e7eb77b6dd825a8da";

export const RUN: { ref: RunRef; tx: string }[] = [
  { ref: "R1", tx: FIRST_MODULE_DEPLOY_TX },
  { ref: "R2", tx: "719e324820222500a14621d15072b864d660ec8f3f3230a1bb611d920ad6bef3" },
  { ref: "R3", tx: "c8fe11af1bbbc19db78c43c21992a37fd90e44af0964894231ea488943e73137" },
  { ref: "R4", tx: "ed11e034ee6a7e0e559822db684fb725d0e3c3167862e1e9a832aa329ccaaee2" },
  { ref: "R5", tx: "e30ad17b2f5c81b5686eedda9fba8e58dd4cf30764a76e2b9d875eb206acdc15" },
  { ref: "R7a", tx: "3f2fe69b31adbe7c35b6abfa62b5f2719e88269239bb3439650ea17ecf51f757" },
  // Run 2, on contract <13329,0>: the heir's claim, the owner's check-in, a wrong heir, release and handover.
  { ref: "R11", tx: "7041013318b43ac474657af05125e61281c9b41817eaa83338926b6cbade682b" },
  { ref: "R10", tx: "74808d2dc0312078d843aab815f7e6b974ed9d46e5c5ac28b7fa5510160e92fe" },
  { ref: "R7b", tx: "b8fd02fec3db658f487184e045c32aac26f10644aa8c8d64586aba5827fe132c" },
  { ref: "R7c", tx: "2096cadaa74a9e31a524746f4ee175aec4b1debf4cbdd14b99bb6003e9855bff" },
  { ref: "R7d", tx: "cf03a54a66962148ea38660ab6f71b1427e8f51551c7421b8b3558ab9f9add5e" },
  { ref: "R8a", tx: "1fe381ce610e98b67957af0dbb9da4ddb466678b29923f180a02a7e4dae84b08" },
  { ref: "R9b", tx: "056ae65eea7123abd789324b87603912dc1711f839e5f98600025a4c030b58de" },
  // Run 3, on contract <13345,0> of the current module: the backup executor takes over.
  { ref: "R12", tx: MODULE_DEPLOY_TX },
  { ref: "R13", tx: "cfbbc75ce8de99b4c9bfe6a827dcac30451bae0e08ab8b67c88cd718241a51ed" },
  { ref: "R14", tx: "f1cbb33f84c9ea4c9cb6ca48eb50a3155032221ebb00dbad75c14bec2f8a1d51" },
  { ref: "R15", tx: "f0672e9cc59f36b402ec3c6a5222d0fddc69bf103a9c0e6ef01a2c26e602b983" },
  { ref: "R16", tx: "581bcda9065e5a930025eaffc8d052521fe6ccaf455a06ab3e881d43832cc5a4" },
  { ref: "R17", tx: "568397f7322e6a7864eb78769ccec065240de5e2871a0643e7803c26e9563665" },
  { ref: "R18", tx: "2d12c88ad4530e7dfb1fc41ba896a79410760e74d3ced3c3562f1487e27afc76" },
  // Run 4: another agent, with its own badge, asks Balcon the status of contract 13329 and pays over x402.
  { ref: "R19", tx: "5bd907c29f6059e602543ae56b82f4b49fa2e131486e935033d1db94c9c75d87" },
  { ref: "R20", tx: "b28544143da197e536411efd75282e2e8fcb0e4803aeebc68f3c17e0d978c120" },
  { ref: "R21", tx: "4fa3a26fe44d9abac9cc439b234a7c82498003ee445007e276f45b49066d419e" },
  // Run 5, on contract <13346,0>: the agent's open-or-grace decisions (log rows 6 to 9), then the owner checks in.
  { ref: "R22", tx: "e38bd174766d85f8c4e89806f81b3be6c8a4c9c9a8378dbb38b86448fd91cbbb" },
  { ref: "R23", tx: "85eb0c2f430a80e8cd897c04031424ae4e06359d8e8454825eb16acc044d91c6" },
  { ref: "R24", tx: "3f96f0cd6078352afdf84aada81ff315baacd2d165d2b580f7efc2ae9b3e312d" },
  { ref: "R25", tx: "127c5744773a5dfbe84d60f831b166ea1a0573753abce6ddae9f5439550202d3" },
  // Run 6, on contract <13347,0> of the current module: Balcon's live agent is the backup and takes over by itself.
  { ref: "R26", tx: "3f343657e2322a89afefde0cc11153b9114acf7a3905d02799337fa67b0e9ec9" },
  { ref: "R27", tx: "13213b3596cb7bfb345173ab2e3acbdee4958df2dbeed7d30f6fd59b40a62d53" },
  { ref: "R28", tx: "aaa40c1fd47dad47a507433198932f275efc9766c6d7ef866777a4d2f3fb5b23" },
  { ref: "R29", tx: "a04d7271edc0880748e28ead198f9af32eaedbf303b1fc55c7dcd5e9c88eeb0b" },
  { ref: "R30", tx: "39fa88d0d7b2146129ab4d174f8bcb635bf59da3d12592c97b87fd1629dca3ac" },
  // Run 8, on contract <13348,0>: the heir declines and the owner's backup heir receives.
  { ref: "R31", tx: "0339110c61456e24b323dba9aa6718eb61bde2057bfdcbe83908aaf2cb1f4e18" },
  { ref: "R32", tx: "2d6da42b6fb71fa1f7f9803684a0c1174fcc99787d4e12ba70408cedbb2c1a76" },
  { ref: "R33", tx: "f49a0d8e96db238c2335697cf1278e03e7c35f618cd74494283f69d7628a8484" },
  { ref: "R34", tx: "54eb0eb45fccf94e31fa108fccccf0de258ff371fb1950e7b210cb70a62ffc62" },
  // Run 9, on contract <13349,0>: the reminder agent warned the owner on Telegram, then the open-or-grace agent waited, then claims opened.
  { ref: "R35", tx: "0d18f44f1dfcea0f221b3730285e0e3e9022900e79b0d53c6dbf5f06335ecd4e" },
  // Run 10, on contract <13350,0>: a habitually late owner; the model gave grace where the rule would have opened, then opened itself.
  { ref: "R36", tx: "202acddcdb8da3685be5fc69038e7f4c3c4ebc407846a73c328adfb3c767f987" },
  { ref: "R37", tx: "3f2ac5b764e752880734ece26afc5d662da09e3f499279a2d3e6da8479933f38" },
  // Run 11, on contract <13334,0>: an heir claims with the Concordium Wallet app on a phone, and Balcon releases.
  { ref: "R38", tx: "ba4e1c36f16bf32e2b422ae0e4dfb5c396747e6458bb165de420e91311eccdfe" },
  { ref: "R39", tx: "a1eaad8c98c5d5c97d58a37ea41907b7c060118c380e5393f23d06711e4729b1" },
  { ref: "R40", tx: "ea65baa269a0839e0fc73e7e41bd7ec3b6aedc777429e09733cfd530f92ae631" },
  // Run 12, on contract <13334,0>: the valuable held elsewhere, claimed and released to the same heir.
  { ref: "R41", tx: "f1e2d87aa303a594bc3f24dae736178c2fec025aff87949698abbd62bfb0dd62" },
  { ref: "R42", tx: "18ced11e36ca3448a1dd0699c52d5e682ca6ab7bb18b003694575eb90c0bff33" },
  { ref: "R43", tx: "e661de5d4d0391b79cc68d9d17fa37b533c51ae57fc407837ffcc8f1e829c35e" },
  { ref: "R44", tx: "31ebbe352af9578a5910b44386e06dbb96c863c0cd7ee545c4fefe68c174a611" },
];

/** For each component in COPY.judges.components, the recorded run's steps that use it. */
export const COMPONENT_RUN: RunRef[][] = [
  ["R1", "R3", "R12", "R13", "R14", "R15", "R16", "R26", "R27", "R28", "R30", "R40", "R42"], // smart contract, with executor recovery in runs 3 and 6
  ["R7b", "R7c", "R7d", "R29", "R33", "R38", "R39", "R41"], // Concordium ID proofs, run 11 from the Concordium Wallet app on a phone
  ["R7b", "R7c"], // audit records
  ["R4", "R5"], // sponsored transactions: editItems paid by the sponsor, the one-tap check-in
  ["R5"], // Ed25519 check-ins
  ["R22", "R23", "R25", "R35", "R36", "R37"], // account nonces: the owner's transfer moved its nonce, and the agent allowed grace before opening; with no sign it opened at once, unless the owner is habitually late
  ["R9b", "R31", "R32", "R43"], // register_data
  ["R2", "R21"], // x402 payments: an owner's fee, another agent's fee
  ["R4", "R38"], // wallets: the browser wallet, and the Concordium Wallet app in run 11
  ["R19", "R20", "R21"], // Agent Registry: a second agent's badge, checked by Balcon before it answers
];
