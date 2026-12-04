import { afterEach, describe, expect, it } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { validateSecurityException } from "../../scripts/security-exception.js";

const root = resolve(import.meta.dir, "../..");
const exception = JSON.parse(readFileSync(resolve(root, "security/exceptions/0.3.0.json"), "utf8"));
const exception031 = JSON.parse(
  readFileSync(resolve(root, "security/exceptions/0.3.1.json"), "utf8"),
);
const changeset031 = `---
"@klnap/payload-slug": patch
---

Correct the installation guidance to list Bun and npm as supported package managers.
`;
const inventory = JSON.parse(
  readFileSync(resolve(root, "artifacts/dependency-advisories-0.2.9.json"), "utf8"),
);
const baselineRaw = readFileSync(
  resolve(root, "security/audit-results/0.3.0-bun-audit.json"),
  "utf8",
);
const rawStderr = readFileSync(
  resolve(root, "security/audit-results/0.3.0-bun-audit.stderr"),
  "utf8",
);
const rawExitCode = readFileSync(
  resolve(root, "security/audit-results/0.3.0-bun-audit.exit-code"),
  "utf8",
);
const inventoryRaw = readFileSync(
  resolve(root, "artifacts/dependency-advisories-0.2.9.json"),
  "utf8",
);
const lockRaw = readFileSync(resolve(root, "bun.lock"), "utf8");
const baseline = JSON.parse(baselineRaw);
const releaseFixtures = {
  "0.3.0": { inventory, inventoryRaw, baselineRaw, rawStderr, rawExitCode },
  "0.3.1": {
    inventory: JSON.parse(
      readFileSync(resolve(root, "artifacts/dependency-advisories-0.3.1.json"), "utf8"),
    ),
    inventoryRaw: readFileSync(resolve(root, "artifacts/dependency-advisories-0.3.1.json"), "utf8"),
    baselineRaw: readFileSync(resolve(root, "security/audit-results/0.3.1-bun-audit.json"), "utf8"),
    rawStderr: readFileSync(resolve(root, "security/audit-results/0.3.1-bun-audit.stderr"), "utf8"),
    rawExitCode: readFileSync(
      resolve(root, "security/audit-results/0.3.1-bun-audit.exit-code"),
      "utf8",
    ),
  },
};
const readConsumerEvidence = (
  exceptionRecord: typeof exception,
  profile: "minimal" | "payloadLexical",
) => {
  const evidence = exceptionRecord.consumerEvidence[profile];
  return {
    manifestRaw: readFileSync(resolve(root, evidence.manifestPath), "utf8"),
    lockRaw: readFileSync(resolve(root, evidence.lockPath), "utf8"),
    auditRaw: readFileSync(resolve(root, evidence.auditPath), "utf8"),
    stderr: readFileSync(resolve(root, evidence.stderrPath), "utf8"),
    exitCode: readFileSync(resolve(root, evidence.exitCodePath), "utf8"),
  };
};
const consumerEvidence = {
  minimal: readConsumerEvidence(exception, "minimal"),
  payloadLexical: readConsumerEvidence(exception, "payloadLexical"),
};
const packageManifest = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
const changelogText = readFileSync(resolve(root, "CHANGELOG.md"), "utf8");
const previousRelease = process.env.SECURITY_EXCEPTION_RELEASE;

const validate = (
  overrides: {
    now?: Date;
    currentRaw?: string;
    currentReport?: Record<string, unknown>;
    exception?: typeof exception;
    lockRaw?: string;
    packageManifest?: typeof packageManifest;
    changesetText?: string | null;
    changelogText?: string;
    consumerEvidence?: typeof consumerEvidence;
  } = {},
) => {
  const activeException = overrides.exception ?? exception;
  const activeChangesetPath = resolve(root, activeException.changeset.path);
  const activeChangeset = existsSync(activeChangesetPath)
    ? readFileSync(activeChangesetPath, "utf8")
    : undefined;
  const activePackageManifest = overrides.packageManifest ?? {
    ...packageManifest,
    version: activeChangeset ? activeException.sourceVersion : activeException.releaseVersion,
  };

  const fixtures = releaseFixtures[activeException.releaseVersion as keyof typeof releaseFixtures];

  return validateSecurityException({
    now: overrides.now ?? new Date("2026-12-02T23:00:00.000Z"),
    packageManifest: activePackageManifest,
    changesetText:
      overrides.changesetText === null ? undefined : (overrides.changesetText ?? activeChangeset),
    changelogText: overrides.changelogText ?? changelogText,
    exception: activeException,
    inventory: fixtures.inventory,
    baselineRaw: fixtures.baselineRaw,
    currentRaw: overrides.currentRaw ?? fixtures.baselineRaw,
    rawStderr: fixtures.rawStderr,
    rawExitCode: fixtures.rawExitCode,
    inventoryRaw: fixtures.inventoryRaw,
    lockRaw: overrides.lockRaw ?? lockRaw,
    currentReport: overrides.currentReport ?? JSON.parse(fixtures.baselineRaw),
    consumerEvidence: overrides.consumerEvidence ?? {
      minimal: readConsumerEvidence(activeException, "minimal"),
      payloadLexical: readConsumerEvidence(activeException, "payloadLexical"),
    },
  });
};

afterEach(() => {
  if (previousRelease === undefined) delete process.env.SECURITY_EXCEPTION_RELEASE;
  else process.env.SECURITY_EXCEPTION_RELEASE = previousRelease;
});

describe("release-scoped security exception", () => {
  it("accepts only the exact high-severity baseline advisories", () => {
    process.env.SECURITY_EXCEPTION_RELEASE = "0.3.0";
    expect(validate()).toHaveLength(21);
    expect(validate()).toContain("GHSA-xm6h-2993-3ch9");
    expect(validate()).toContain("GHSA-9hmx-4f52-v64x");
    expect(validate()).not.toContain("GHSA-p96f-8xj2-g85p");
    expect(exception.expiresAt).toBe("2026-12-16T22:52:58Z");
  });

  it("accepts the versioned release after its approved Changeset is consumed", () => {
    process.env.SECURITY_EXCEPTION_RELEASE = "0.3.0";
    expect(
      validate({
        packageManifest: { ...packageManifest, version: "0.3.0" },
        changesetText: null,
        changelogText: "# Changelog\n\n## 0.3.0\n",
      }),
    ).toHaveLength(21);
  });

  it("accepts the separately authorized 0.3.1 exception only for its exact patch Changeset", () => {
    process.env.SECURITY_EXCEPTION_RELEASE = "0.3.1";
    expect(
      validate({
        now: new Date("2026-12-04T03:00:00.000Z"),
        exception: exception031,
        packageManifest: { ...packageManifest, version: "0.3.0" },
        changesetText: changeset031,
      }),
    ).toHaveLength(22);
    expect(exception031.sourceVersion).toBe("0.3.0");
    expect(exception031.releaseVersion).toBe("0.3.1");
    expect(exception031.expiresAt).toBe("2026-12-18T00:00:00Z");
  });

  it("accepts 0.3.1 versioned state after Changesets consumes the patch Changeset", () => {
    process.env.SECURITY_EXCEPTION_RELEASE = "0.3.1";
    expect(
      validate({
        now: new Date("2026-12-04T03:00:00.000Z"),
        exception: exception031,
        packageManifest: { ...packageManifest, version: "0.3.1" },
        changesetText: null,
        changelogText: "# Changelog\n\n## 0.3.1\n",
      }),
    ).toHaveLength(22);
  });

  it("rejects extending the 0.3.1 exception expiry", () => {
    process.env.SECURITY_EXCEPTION_RELEASE = "0.3.1";
    const changed = structuredClone(exception031);
    changed.expiresAt = "2026-12-19T00:00:00Z";
    expect(() => validate({ exception: changed })).toThrow(
      "package or release scope does not match the candidate",
    );
  });

  it("rejects a further advisory on top of the 0.3.1 DOMPurify baseline", () => {
    process.env.SECURITY_EXCEPTION_RELEASE = "0.3.1";
    const changed = structuredClone(JSON.parse(releaseFixtures["0.3.1"].baselineRaw));
    changed.dompurify.push({
      url: "https://github.com/advisories/GHSA-2345-6789-2345",
      severity: "high",
      vulnerable_versions: "<4.0.0",
    });
    expect(() =>
      validate({
        now: new Date("2026-12-04T03:00:00.000Z"),
        exception: exception031,
        currentReport: changed,
      }),
    ).toThrow("Current security findings differ from the approved complete audit baseline");
  });

  it("rejects the temporary exception for any other candidate version", () => {
    process.env.SECURITY_EXCEPTION_RELEASE = "0.3.0";
    expect(() => validate({ packageManifest: { ...packageManifest, version: "0.3.1" } })).toThrow(
      "package or release scope does not match the candidate",
    );
  });

  it("rejects a versioned release without its changelog heading", () => {
    process.env.SECURITY_EXCEPTION_RELEASE = "0.3.0";
    expect(() =>
      validate({
        packageManifest: { ...packageManifest, version: "0.3.0" },
        changesetText: null,
        changelogText: "# Changelog\n\n## 0.2.10\n",
      }),
    ).toThrow("versioned release does not match the consumed Changeset");
  });

  it("fails closed after the fourteen-day approval window", () => {
    process.env.SECURITY_EXCEPTION_RELEASE = "0.3.0";
    expect(() => validate({ now: new Date("2026-12-16T22:52:58.000Z") })).toThrow(
      "expired or has an invalid validity window",
    );
  });

  it("rejects changing the approved timestamp or expiry", () => {
    process.env.SECURITY_EXCEPTION_RELEASE = "0.3.0";
    const changed = structuredClone(exception);
    changed.approvedAt = "2026-12-03T00:00:00Z";
    changed.expiresAt = "2026-12-17T00:00:00Z";
    expect(() => validate({ exception: changed })).toThrow(
      "package or release scope does not match the candidate",
    );
  });

  it("rejects weakening the documented exposure or mitigations", () => {
    process.env.SECURITY_EXCEPTION_RELEASE = "0.3.0";
    const changed = structuredClone(exception);
    changed.exposure.happyDom = "No exposure.";
    expect(() => validate({ exception: changed })).toThrow(
      "package or release scope does not match the candidate",
    );
  });

  it("rejects an audit with a newly discovered advisory", () => {
    process.env.SECURITY_EXCEPTION_RELEASE = "0.3.0";
    const changed = structuredClone(baseline);
    changed.tar.push({
      url: "https://github.com/advisories/GHSA-2345-6789-2345",
      severity: "high",
      vulnerable_versions: "<1.0.0",
    });
    expect(() => validate({ currentReport: changed })).toThrow(
      "Current security findings differ from the approved complete audit baseline",
    );
  });

  it("rejects any changed raw audit report even when findings appear unchanged", () => {
    process.env.SECURITY_EXCEPTION_RELEASE = "0.3.0";
    expect(() => validate({ currentRaw: `${baselineRaw}\n` })).toThrow(
      "current raw audit differs from the retained approved baseline",
    );
  });

  it("rejects a changed affected package path or version record", () => {
    process.env.SECURITY_EXCEPTION_RELEASE = "0.3.0";
    const changed = structuredClone(exception);
    changed.advisories[0].dependencyPaths.push("unexpected > dependency");
    expect(() => validate({ exception: changed })).toThrow(
      "does not exactly match the 21 approved high advisories and paths",
    );
  });

  it("rejects changed consumer audits and dependency graphs", () => {
    process.env.SECURITY_EXCEPTION_RELEASE = "0.3.0";
    const changedEvidence = structuredClone(consumerEvidence);
    changedEvidence.payloadLexical.auditRaw = `${changedEvidence.payloadLexical.auditRaw} `;
    expect(() => validate({ consumerEvidence: changedEvidence })).toThrow(
      "retained payloadLexical consumer evidence changed or is incomplete",
    );
  });

  it("rejects a changed locked version or dependency edge", () => {
    process.env.SECURITY_EXCEPTION_RELEASE = "0.3.0";
    expect(() => validate({ lockRaw: lockRaw.replace('"tar@7.5.23"', '"tar@7.5.24"') })).toThrow(
      "full dependency graph changed",
    );
    expect(() =>
      validate({ lockRaw: lockRaw.replace('"happy-dom": "^20.9.0"', '"happy-dom": "^21.0.4"') }),
    ).toThrow("full dependency graph changed");
  });

  it("rejects a newly introduced path elsewhere in the lockfile", () => {
    process.env.SECURITY_EXCEPTION_RELEASE = "0.3.0";
    const changedLock = lockRaw.replace(
      '"is-cidr": "^7.0.0"',
      '"is-cidr": "^7.0.0", "new-tar-path": "tar@7.5.23"',
    );
    expect(changedLock).not.toBe(lockRaw);
    expect(() => validate({ lockRaw: changedLock })).toThrow("full dependency graph changed");
  });

  it("rejects a missing baseline finding so remediation requires removing the exception", () => {
    process.env.SECURITY_EXCEPTION_RELEASE = "0.3.0";
    const changed = structuredClone(baseline);
    changed["happy-dom"].pop();
    expect(() => validate({ currentReport: changed })).toThrow(
      "Current security findings differ from the approved complete audit baseline",
    );
  });

  it("rejects use outside the explicitly approved release", () => {
    process.env.SECURITY_EXCEPTION_RELEASE = "0.3.1";
    expect(() => validate()).toThrow("not enabled for this workflow release");
  });
});
