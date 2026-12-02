import { describe, expect, it } from "bun:test";
import { supportsPackageNodeVersion } from "../../scripts/supported-node-version.js";

describe("supportsPackageNodeVersion", () => {
  it("accepts the declared Node.js release lines", () => {
    for (const version of ["22.23.5", "22.24.0", "24.22.3", "24.23.0", "26.13.1", "27.0.0"]) {
      expect(supportsPackageNodeVersion(version)).toBe(true);
    }
  });

  it("rejects versions outside the declared engine range", () => {
    for (const version of [
      "22.23.4",
      "23.0.0",
      "24.22.2",
      "25.0.0",
      "26.13.0",
      "not-a-version",
      "22.23",
    ]) {
      expect(supportsPackageNodeVersion(version)).toBe(false);
    }
  });
});
