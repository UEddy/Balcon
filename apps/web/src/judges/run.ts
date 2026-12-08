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
];
