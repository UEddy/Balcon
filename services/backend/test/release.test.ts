import { describe, expect, it } from "vitest";
import { releaseFromPath } from "../src/release.js";

describe("releaseFromPath", () => {
  it("reads the release tag deploy.sh installed into", () => {
    expect(releaseFromPath("/opt/balcon/releases/backend-e806815/services/backend/dist/release.js")).toBe("backend-e806815");
  });
  it("is null outside a release directory", () => {
    expect(releaseFromPath("/home/user/Balcon/services/backend/src/release.ts")).toBeNull();
  });
});
