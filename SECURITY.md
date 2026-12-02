# Security policy

## Supported versions

Only the latest published version receives fixes.

## Reporting a vulnerability

Report vulnerabilities privately through [GitHub private vulnerability reporting](https://github.com/klnap/payload-slug/security/advisories/new). Do not open a public issue. Expect an acknowledgement within a few days.

## Scope

The package runs inside your Payload server and admin. Relevant reports include slug handling that bypasses access control, the server function exposing data, and release or supply-chain weaknesses. The release workflow uses npm Trusted Publishing and publishes provenance. Report missing or invalid provenance as a supply-chain issue.

## Temporary release security exception

Release `0.2.10` had a separate exception expiring at **2026-12-16 17:56:24 UTC**. For `0.3.0` only, the maintainer accepted exactly the 21 high findings recorded in the [release exception](https://github.com/klnap/payload-slug/blob/main/security/exceptions/0.3.0.json): 19 npm `12.2.3` bundled `tar` findings and the Happy DOM advisories `GHSA-c8p4-j97h-3vg8` and `GHSA-834v-8h66-3h79` through Payload 3.94.1 and Lexical 0.50.0. The exception expires at **2026-12-16 22:52:58 UTC** and must be removed sooner if compatible fixes become available. It binds exact IDs, versions, paths, audit and consumer evidence. No moderate, new, or changed findings are accepted. The record documents exploit exposure, mitigation, and residual supply-chain and consumer risk; this is a temporary risk acceptance, not remediation or a general suppression.
