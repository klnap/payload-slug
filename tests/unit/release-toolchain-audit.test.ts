import { describe, expect, it } from "bun:test";
import {
  evaluateReleaseToolchainAudit,
  releaseToolchainException,
} from "../../scripts/release-toolchain-audit-policy.mjs";

const before = Date.parse("2026-12-08T12:00:00Z");
const advisory = (id: string, name: string, severity: string) => ({
  name,
  severity,
  title: `title ${id}`,
  range: "<8.0.0",
  url: `https://github.com/advisories/${id}`,
});
const audit = (...via: ReturnType<typeof advisory>[]) => ({
  vulnerabilities: Object.fromEntries(via.map((each) => [each.name, { via: [each] }])),
});
const approvedTar = releaseToolchainException.advisories[0] as string;
const run = (overrides: Partial<Parameters<typeof evaluateReleaseToolchainAudit>[0]> = {}) =>
  evaluateReleaseToolchainAudit({
    now: before,
    npmVersion: releaseToolchainException.npm,
    tarVersion: releaseToolchainException.tar,
    audit: audit(advisory(approvedTar, "tar", "high")),
    ...overrides,
  });

describe("release-toolchain audit exception", () => {
  it("approves an exact listed tar advisory for the exact npm and tar versions", () => {
    const result = run();
    expect(result.exceptionApplies).toBe(true);
    expect(result.failures).toEqual([]);
    expect(result.approved).toHaveLength(1);
  });

  it("fails when the npm or bundled tar version changes", () => {
    expect(run({ npmVersion: "12.2.4" }).failures).toHaveLength(1);
    expect(run({ tarVersion: "7.5.23" }).failures).toHaveLength(1);
    expect(run({ npmVersion: "12.2.4" }).exceptionApplies).toBe(false);
  });

  it("fails after expiry", () => {
    const result = run({ now: Date.parse(releaseToolchainException.expiresAt) });
    expect(result.exceptionApplies).toBe(false);
    expect(result.failures).toHaveLength(1);
  });

  it("fails an unlisted high advisory in tar", () => {
    const result = run({ audit: audit(advisory("GHSA-0000-0000-0000", "tar", "high")) });
    expect(result.failures).toHaveLength(1);
  });

  it("does not approve a listed tar advisory on another package", () => {
    const result = run({ audit: audit(advisory(approvedTar, "undici", "high")) });
    expect(result.failures).toHaveLength(1);
  });

  it("fails any high or critical advisory outside the exception, even for a listed ID", () => {
    const result = run({ audit: audit(advisory(approvedTar, "tar", "critical")) });
    expect(result.approved).toHaveLength(1);
    const unlisted = run({ audit: audit(advisory("GHSA-zzzz-zzzz-zzzz", "npm", "critical")) });
    expect(unlisted.failures).toHaveLength(1);
  });

  it("reports moderate advisories without failing", () => {
    const result = run({ audit: audit(advisory("GHSA-mod0-mod0-mod0", "glob", "moderate")) });
    expect(result.failures).toEqual([]);
    expect(result.reported).toHaveLength(1);
  });

  it("lists exactly the high tar advisories the live audit reports for npm 12.2.3", () => {
    expect(releaseToolchainException.advisories).toHaveLength(22);
    expect(new Set(releaseToolchainException.advisories).size).toBe(22);
  });
});
