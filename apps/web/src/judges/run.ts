/**
 * The recorded testnet run, as in docs/testnet-run.md. A row appears on
 * /judges once its transaction hash is filled in here.
 */
import type { COPY } from "../copy";

export type RunRef = keyof typeof COPY.judges.runSteps;

export const MODULE_REF = "ff5c83834963b2a6c80d3192459c4c8fe31532bcd2016596aff07bc0d946252f";
export const MODULE_DEPLOY_TX = "f7c8dc0e290f3ea098136ca2b2f3fff0ead2be8a73b90c1e7eb77b6dd825a8da";
export const CONTRACT_RELEASE = "https://github.com/UEddy/Balcon/releases/tag/contract-27e6696";

export const RUN: { ref: RunRef; tx: string }[] = [
  { ref: "R1", tx: MODULE_DEPLOY_TX },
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
];

/** For each component in COPY.judges.components, the recorded run's steps that use it. */
export const COMPONENT_RUN: RunRef[][] = [
  ["R1", "R3"], // smart contract
  ["R7b", "R7c", "R7d"], // Concordium ID proofs
  ["R7b", "R7c"], // audit records
  ["R4", "R5"], // sponsored transactions: editItems paid by the sponsor, the one-tap check-in
  ["R5"], // Ed25519 check-ins
  [], // account nonces: read only, nothing sent
  ["R9a", "R9b"], // register_data
  ["R2"], // x402 payments
  ["R4"], // wallets
  [], // Agent Registry: the registry transactions are in docs/testnet-run.md
];
