# Security policy

## Supported versions

Only the latest published version receives fixes.

## Reporting a vulnerability

Report vulnerabilities privately through [GitHub private vulnerability reporting](https://github.com/klnap/payload-slug/security/advisories/new). Do not open a public issue. Expect an acknowledgement within a few days.

## Scope

The package runs inside your Payload server and admin. Relevant reports include slug handling that bypasses access control, the server function exposing data, and release or supply-chain weaknesses. The release workflow uses npm Trusted Publishing and publishes provenance. Report missing or invalid provenance as a supply-chain issue.

## Release toolchain

The project audit is `bun audit --audit-level=high` on the frozen lockfile. It runs in CI and in the release workflow, with no exceptions. The project has no npm devDependency, so `bun audit` does not see the npm CLI that releases use.

Release jobs install `npm@12.2.3` into `$RUNNER_TEMP/release-npm`, outside the project, and put that copy first on `PATH`. Then `node scripts/release-toolchain-audit.mjs` audits that installed tree with `npm audit --json`. It checks the installed npm and bundled `tar` versions and fails on any high or critical advisory that the exception does not cover.

Installed versions: npm 12.2.3 bundles `tar@7.5.22`. Its dependencies are bundled inside the npm tarball, so overrides cannot change them. No npm release bundles `tar` 8.x, although `tar` 8.1.x exists. These are upstream findings the package cannot fix. They are not fixed.

Temporary exception (`scripts/release-toolchain-audit-policy.mjs`), expiring **2026-12-16 18:02 UTC**. It covers exactly the 22 high-severity advisories that `npm audit` reports for `tar@7.5.22` inside npm 12.2.3:

GHSA-25mm-r35j-6hgm, GHSA-343g-5v7x-x325, GHSA-3wwj-8j6r-q339, GHSA-4pf9-5fpx-xmr6, GHSA-5qxq-cgm8-6j7r, GHSA-6wwr-g865-f46r, GHSA-72fp-85cc-g945, GHSA-7c32-79xj-j3jp, GHSA-9239-v992-p74f, GHSA-98v3-7xjr-fg83, GHSA-9hmx-4f52-v64x, GHSA-ffhw-4r4q-5cwv, GHSA-gvrf-jx37-rjv5, GHSA-hqgx-p3r3-2cfg, GHSA-jmj2-9c5q-vw73, GHSA-mhqm-9wj8-w7r4, GHSA-mpg7-vg3p-wc3m, GHSA-ph3c-p786-j4rp, GHSA-qv2w-fc3h-pm27, GHSA-rgjp-p5j7-w36x, GHSA-wpwg-r92p-fjjh, GHSA-xm6h-2993-3ch9

The exception applies only while npm is exactly 12.2.3 and bundled `tar` is exactly 7.5.22, and only to `tar` advisories with those IDs. Any other high or critical advisory fails the gate, and so does any version change or the expiry. Moderate advisories (`glob`, `minimatch`, and one `tar` moderate) are reported and do not block.

Applicability to the release workflow: npm extracts only this repository's packed tarball and the registry archives for the isolated consumer install. Install scripts are disabled. The publish job, which holds the OIDC identity, is separate from the pack and verification jobs. SHA-512 is checked before publication, and integrity, signature and provenance are checked afterward.

Residual risk: a crafted archive reaching npm through the registry could exploit parser, symlink or memory-exhaustion defects in `tar`. The controls reduce exposure but do not remove the vulnerable code. Remove the exception when npm ships a release that bundles `tar` 8.x or newer, and no later than its expiry.
