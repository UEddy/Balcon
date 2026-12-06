/**
 * The recorded testnet run, as in docs/testnet-run.md. A row appears on
 * /judges once its transaction hash is filled in here.
 */
import type { COPY } from "../copy";

export type RunRef = keyof typeof COPY.judges.runSteps;

export const MODULE_REF = "ff5c83834963b2a6c80d3192459c4c8fe31532bcd2016596aff07bc0d946252f";
export const MODULE_DEPLOY_TX = "f7c8dc0e290f3ea098136ca2b2f3fff0ead2be8a73b90c1e7eb77b6dd825a8da";
export const CONTRACT_RELEASE = "https://github.com/UEddy/Balcon/releases/tag/contract-27e6696";

export const RUN: { ref: RunRef; tx: string }[] = [{ ref: "R1", tx: MODULE_DEPLOY_TX }];
