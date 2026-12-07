# Security policy

## Supported versions

Only the latest published version receives fixes.

## Reporting a vulnerability

Report vulnerabilities privately through [GitHub private vulnerability reporting](https://github.com/klnap/payload-slug/security/advisories/new). Do not open a public issue. Expect an acknowledgement within a few days.

## Scope

The package runs inside your Payload server and admin. Relevant reports include slug handling that bypasses access control, the server function exposing data, and release or supply-chain weaknesses. The release workflow uses npm Trusted Publishing and publishes provenance. Report missing or invalid provenance as a supply-chain issue.

## Release toolchain

Dependency audits run as `bun audit --audit-level=high` in CI and before every release, with no exceptions. The `dompurify` and `happy-dom` overrides in `package.json` keep Payload's development dependencies on patched releases, and an `esbuild` override keeps the schema-push tooling used by the tests current. None of them ship with the package.

Release operations use the npm CLI that ships with the pinned Node.js release. Each workflow records the Node.js, npm and bundled `tar` versions. At the time of writing, that npm (11.x) bundles `tar` 7.x, which has published high-severity extraction advisories fixed only in `tar` 8; no released npm yet bundles it. This is an upstream toolchain risk the package cannot remediate, and no exception covers it. The workflows use npm only to pack this repository's own files, to publish that tarball with Trusted Publishing, and to install the tarball and its pinned registry dependencies, with lifecycle scripts disabled, into an isolated test consumer. That install extracts third-party registry archives with the affected `tar`, which is the residual exposure. The shipped tarball contains no `tar` or npm code. Reassess whenever npm bundles `tar` 8 or later.
