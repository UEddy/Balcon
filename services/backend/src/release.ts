/**
 * The backend release this process runs, from its install path: deploy/deploy.sh
 * unpacks each CI release into /opt/balcon/releases/backend-<commit>/, so the
 * commit is read from where this file lives. Elsewhere (tests, local runs) it is null.
 */
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

export function releaseFromPath(path: string): string | null {
  const m = /\/releases\/(backend-[0-9a-f]{7,40})\//.exec(path);
  return m ? m[1]! : null;
}

export function currentRelease(): string | null {
  try {
    return releaseFromPath(realpathSync(fileURLToPath(import.meta.url)));
  } catch {
    return null;
  }
}
