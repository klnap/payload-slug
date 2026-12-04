# Maintaining

Shared package infrastructure follows the read-only reference at
[`klnap/npm-package-template`](https://github.com/klnap/npm-package-template). This package keeps its
Payload-specific exports, CSS asset, integration tests, and supported Node.js floors.

## Development and quality gates

Use Bun `1.4.5` and the Node.js range declared in `package.json`.

```sh
bun install --frozen-lockfile
bun run check
npm pack --ignore-scripts
scripts/consumer-smoke.sh klnap-payload-slug-<version>.tgz
```

`bun run check` runs formatting, lint, typechecking, Knip, unit and integration tests, the build,
publint, and Are the Types Wrong. The packed consumer test checks the published file allowlist,
TypeScript inference and errors, ESM imports, the admin export, and a real Payload/SQLite operation
on the minimum and latest supported Payload 3.x versions. CI also runs the packed runtime smoke test
on each declared Node.js minimum.

`bun run test:postgres` runs the isolated PostgreSQL integration suite. Set
`PAYLOAD_TEST_POSTGRES_URL` to a disposable database; the suite uses Payload's schema push and writes
test documents, so it must not point at application data. CI runs it against PostgreSQL 17.

The project typecheck sets `skipLibCheck` because Payload 3.94.1 transitively includes incompatible
Next.js and Bun ambient declarations and references the untyped `minimist` package. The isolated
consumer fixture still checks this package's declarations and public API.

## Package contract

- Preserve the package name, release history, ESM-only exports, CSS side effect, Payload peers, and
  actual tested Node.js range.
- `package.json` is the published file allowlist: `dist`, `README.md`, `docs/performance.md`,
  `example/README.md`, `SECURITY.md`, `CHANGELOG.md`, and `LICENSE`. Keep the consumer smoke test's
  expected file list synchronized with it.
- Keep the exact npm registry in `publishConfig`; do not add workspace or local path dependencies.
- Build output includes JavaScript, declarations, source maps, and the admin stylesheet.

## Changesets release lifecycle

Add a changeset for consumer-visible changes. Do not add one for repository-only maintenance. Use
patch for compatible changes, minor for breaking changes before `1.0.0`, and major from `1.0.0`.

```text
Pull request and CI
→ squash merge to main
→ automated Changesets Release PR
→ maintainer approves its workflow run and merges it
→ build, pack, and verify the tarball
→ npm Trusted Publishing
→ verify npm integrity, provenance, signatures, and dist-tag
→ create or verify the source-commit tag and immutable GitHub Release
```

The release workflow uses Changesets' `select-mode`, `version`, `pack`, and `publish` actions. The
version job opens the Release PR with a job-scoped `GITHUB_TOKEN`. The read-only pack job runs
`bun run check`, packs once, and verifies the publish-plan integrity, package identity, source commit,
file allowlist, TypeScript consumer, and Payload runtime. The publish job receives npm OIDC permission
and publishes that same tarball without rebuilding it. The `finalize` job waits for npm to serve the
version, then verifies the tarball's integrity, the `latest` dist-tag, the SLSA provenance subject
digest, source commit, and workflow, and the registry signature and attestation of this package alone.
It then creates only a missing source-commit tag or GitHub Release; a conflicting tag or a draft,
prerelease, or mutable Release fails without writes. A separate non-gating `deps-signatures` job audits
dependency signatures.

Release runs serialize without canceling an active publication. Do not publish a new version for
repository-only changes or move an existing tag.

### Recovering a partial release

- Build or verification failure: fix the cause, then rerun the workflow on `main`.
- OIDC failure: verify the npm Trusted Publisher and `npm` environment bindings, then rerun.
- An npm version already exists: verify its integrity against the packed artifact and verify
  provenance; never overwrite it. If Changesets reports no new publication, the workflow stops.
- npm succeeds but finalization fails: do not republish. Re-run the failed `finalize` job, or dispatch
  the Release workflow on `main` with `finalize_version`, `finalize_source_sha`, and
  `finalize_tarball_sha512` from the run's job summary. Finalization re-verifies the artifact and
  creates only a missing tag or Release; a conflict stops it without writes.

After a successful release, verify `npm view @klnap/payload-slug@<version> dist.integrity` and the
provenance on npm. Do not claim Trusted Publishing works until a successful OIDC publication proves
it.

## npm Trusted Publishing

Configure npm with repository `klnap/payload-slug`, workflow `.github/workflows/release.yml`, and
environment `npm`. Allow direct `npm publish`; this workflow does not use staged publishing or
`npm dist-tag`. No `NPM_TOKEN` or other long-lived publication credential belongs in GitHub.

The `npm` environment allows deployments only from `main`. Keep OIDC permission scoped to the
`publish` job.

## GitHub and dependency settings

Repository settings are external to this checkout. The active `main` ruleset requires pull requests,
strict `verify` and `security` checks, resolved review conversations, and linear history. It allows
no required approvals for the solo maintainer and blocks branch deletion and force-pushes. The
active `v*` tag ruleset blocks updates and deletion.

GitHub Actions defaults to read-only token permissions and can create the Changesets Release PR.
Full-SHA action pinning, secret scanning and push protection, private vulnerability reporting,
CodeQL, and immutable releases are enabled. Dependabot alerts are disabled; Renovate applies
`renovate.json`, including vulnerability alerts, delays ordinary updates by three days, pins action
digests, and leaves security and runtime dependency updates for review. The repository currently
allows all Actions but requires action SHA pinning.

The package also retains its `security` required check, which runs
`bun scripts/security-exception.ts` and zizmor. The current 0.2.10 exception is limited to the exact
19 high-severity findings, versions,
and dependency paths in `security/exceptions/0.2.10.json`; the five moderate findings remain outside
the exception. The check compares the complete live Bun audit result, lockfile paths, retained raw
report, and advisory inventory before producing IDs for the pull-request dependency review. It fails
on drift or after the 14-day expiry. Remove the exception immediately when a compatible upstream fix
is available; without an exception file, the normal high-severity audit runs. Do not copy this
exception into another release. Keep this check until the repository's required status checks are
deliberately updated.

## Extraction history

This remains a standalone release package. The Bun workspace includes the root package so Changesets
can discover and version it, and the private `example/payload` playground for local integration. Keep
the example private and out of release plans; do not add workspace or local-path specifiers to the
published package's dependency fields, or restore host-repository aliases and assumptions.
