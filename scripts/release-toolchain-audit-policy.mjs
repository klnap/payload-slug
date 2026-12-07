// Temporary exception for the release toolchain only. The npm CLI that the release workflows install
// (npm 12.2.3) bundles tar@7.5.22. npm bundles its dependencies, so an override cannot reach them, and
// no npm release bundles tar 8.x. The exception covers exactly the high-severity tar advisories that
// `npm audit` reports for that tree, and only while npm and tar are exactly these versions.
export const releaseToolchainException = {
  expiresAt: "2026-12-16T18:02:00Z",
  npm: "12.2.3",
  tar: "7.5.22",
  advisories: [
    "GHSA-25mm-r35j-6hgm",
    "GHSA-343g-5v7x-x325",
    "GHSA-3wwj-8j6r-q339",
    "GHSA-4pf9-5fpx-xmr6",
    "GHSA-5qxq-cgm8-6j7r",
    "GHSA-6wwr-g865-f46r",
    "GHSA-72fp-85cc-g945",
    "GHSA-7c32-79xj-j3jp",
    "GHSA-9239-v992-p74f",
    "GHSA-98v3-7xjr-fg83",
    "GHSA-9hmx-4f52-v64x",
    "GHSA-ffhw-4r4q-5cwv",
    "GHSA-gvrf-jx37-rjv5",
    "GHSA-hqgx-p3r3-2cfg",
    "GHSA-jmj2-9c5q-vw73",
    "GHSA-mhqm-9wj8-w7r4",
    "GHSA-mpg7-vg3p-wc3m",
    "GHSA-ph3c-p786-j4rp",
    "GHSA-qv2w-fc3h-pm27",
    "GHSA-rgjp-p5j7-w36x",
    "GHSA-wpwg-r92p-fjjh",
    "GHSA-xm6h-2993-3ch9",
  ],
};

const BLOCKING_SEVERITIES = new Set(["high", "critical"]);

/**
 * Applies the exception to `npm audit --json` output for the installed release toolchain.
 * High and critical advisories fail unless the exception covers them. Lower severities are reported.
 */
export function evaluateReleaseToolchainAudit({ now, npmVersion, tarVersion, audit }) {
  const exceptionApplies =
    now < Date.parse(releaseToolchainException.expiresAt) &&
    npmVersion === releaseToolchainException.npm &&
    tarVersion === releaseToolchainException.tar;

  const failures = new Set();
  const approved = new Set();
  const reported = new Set();
  for (const [packageName, vulnerability] of Object.entries(audit.vulnerabilities ?? {})) {
    for (const advisory of vulnerability.via ?? []) {
      // A string names a dependency that carries an advisory listed elsewhere, so it adds no finding.
      if (typeof advisory !== "object") continue;
      const id = advisory.url?.split("/").pop() ?? `unidentified advisory in ${packageName}`;
      const name = advisory.name ?? packageName;
      const label = `${id} ${name}@${advisory.range ?? "*"} (${advisory.severity})`;
      if (!BLOCKING_SEVERITIES.has(advisory.severity)) {
        reported.add(label);
        continue;
      }
      const isApproved =
        exceptionApplies && name === "tar" && releaseToolchainException.advisories.includes(id);
      if (isApproved) approved.add(label);
      else failures.add(`${label}: ${advisory.title ?? "no title"}`);
    }
  }

  return {
    exceptionApplies,
    approved: [...approved],
    failures: [...failures],
    reported: [...reported],
  };
}
