# Security policy

## Supported versions

Only the latest published version receives fixes.

## Reporting a vulnerability

Report vulnerabilities privately through [GitHub private vulnerability reporting](https://github.com/klnap/payload-slug/security/advisories/new). Do not open a public issue. Expect an acknowledgement within a few days.

## Scope

The package runs inside your Payload server and admin. Relevant reports include slug handling that bypasses access control, the server function exposing data, and release or supply-chain weaknesses. The release workflow uses npm Trusted Publishing and publishes provenance. Report missing or invalid provenance as a supply-chain issue.

## Temporary release security exception

For release `0.2.10` only, the maintainer has accepted exactly 21 high-severity dependency findings: the 19 previously recorded findings plus `GHSA-xm6h-2993-3ch9` and `GHSA-9hmx-4f52-v64x` for `tar@7.5.23`, resolved through the pinned `npm@12.2.3` release-tool paths. Those two advisories affect `tar` versions below `8.0.0`; the fixed version is outside npm's declared `tar@^7.5.22` range.

This exception expires at **2026-12-16 17:56:24 UTC** and must be removed earlier if compatible remediation becomes available. The validator requires the exact retained raw audit, lockfile, advisory IDs, versions, and paths. Any new or changed finding remains blocking. This is a time-limited risk acceptance, not a remediation or a general suppression.
