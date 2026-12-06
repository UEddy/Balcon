import { calculateModuleReference, versionedModuleSourceFromBuffer, ModuleReference } from "@concordium/web-sdk";
import { describe, expect, it } from "vitest";
import { checkModule, moduleRefOf, parseArgs } from "../src/deployModule.js";

const LINK = "https://github.com/UEddy/Balcon/releases/download/contract-abc1234/module.wasm.v1.tar";

function versioned(wasm: Buffer): Uint8Array {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(1, 0);
  head.writeUInt32BE(wasm.length, 4);
  return new Uint8Array(Buffer.concat([head, wasm]));
}
// Not real Wasm: the checks only look at the header, the section name and the link.
const body = Buffer.concat([Buffer.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]), Buffer.from("concordium-build-info"), Buffer.from(LINK)]);
const file = versioned(body);

describe("module deploy checks", () => {
  it("computes the same reference as the SDK", () => {
    const sdk = ModuleReference.toHexString(calculateModuleReference(versionedModuleSourceFromBuffer(file.slice().buffer as ArrayBuffer)));
    expect(moduleRefOf(file)).toBe(sdk);
  });

  it("returns the Wasm bytes when the reference and link match", () => {
    expect(Buffer.from(checkModule(file, { expectRef: moduleRefOf(file), sourceLink: LINK }))).toEqual(body);
  });

  it("refuses a different reference, a missing link or missing build info", () => {
    expect(() => checkModule(file, { expectRef: "0".repeat(64), sourceLink: LINK })).toThrow(/differs/);
    const other = LINK.replace("abc1234", "def5678");
    expect(() => checkModule(file, { expectRef: moduleRefOf(file), sourceLink: other })).toThrow(/source link/);
    const bare = versioned(Buffer.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]));
    expect(() => checkModule(bare, { expectRef: moduleRefOf(bare), sourceLink: LINK })).toThrow(/build information/);
  });

  it("refuses a truncated module or a V0 module", () => {
    expect(() => moduleRefOf(file.slice(0, file.length - 1))).toThrow(/length/);
    const v0 = file.slice();
    v0[3] = 0;
    expect(() => moduleRefOf(v0)).toThrow(/V1/);
  });

  it("is a dry run unless --send is given, and only accepts Balcon release links", () => {
    expect(parseArgs(["--module", "m", "--expect-ref", "a".repeat(64), "--source-link", LINK])).toMatchObject({ send: false });
    expect(parseArgs(["--module", "m", "--expect-ref", "a".repeat(64), "--source-link", LINK, "--send"]).send).toBe(true);
    expect(() => parseArgs(["--module", "m", "--expect-ref", "a".repeat(64), "--source-link", "https://example.com/x.tar"])).toThrow();
    expect(() => parseArgs(["--module", "m", "--expect-ref", "A".repeat(64), "--source-link", LINK])).toThrow();
  });
});
