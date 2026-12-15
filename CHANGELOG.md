# Changelog

## 0.3.4

### Patch Changes

- 5331110: Describe localized editing, preview and nested sources without implying that preview reserves unique values.

## 0.3.3

### Patch Changes

- edd6603: Treat a slug as localized whenever it or an ancestor group or named tab is localized. Slugs nested in a localized group or tab now use locale-aware slugify rules (for example German `Übung` becomes `uebung`) and locale-scoped draft placeholders when saved, matching schema validation. The publish guard that blocks publishing while another locale still holds a draft placeholder now also works at any nesting depth under a localized ancestor, and still recognizes placeholders written by earlier versions without a locale suffix. The Admin Auto preview follows the same rule, resolves its schema path correctly, and reads nested source values, so previews match persisted slugs.

## 0.3.2

### Patch Changes

- cbd11fe: Exclude the local playground guide from the published package; the README links to it on GitHub.

## 0.3.1

### Patch Changes

- 95e3985: Correct the installation guidance to list Bun and npm as supported package managers.

## 0.3.0

### Minor Changes

- fe1ca20: Require localized slug fields to use an effectively localized source field.

## 0.2.10

### Patch Changes

- 2e712c6: Fix slug live preview updates, nested slug preservation, Auto input normalization, locale-aware custom slugification, and asynchronous preview failures. Draft placeholders are now limited to draft creates.

## 0.2.9

### Patch Changes

- 900c9c8: Release workflow only: accept npm 12 single-value output when waiting for the published version. No runtime change.

## 0.2.8

### Patch Changes

- 9694424: Release workflow only: enforce a ten-minute registry deadline and verify GitHub Release immutability.

## 0.2.7

### Patch Changes

- b3c39fa: Release workflow and CI only: install the Bun version from packageManager instead of the latest Bun. No runtime change.

## 0.2.6

### Patch Changes

- 0cacc29: Release workflow only: allow up to ten minutes for npm to serve provenance attestations before verifying a release. No runtime change.

## 0.2.5

### Patch Changes

- cf6416a: Release workflow only: verify each published release after publication, matching npm-package-template. No runtime change.
- 165fa8a: Release workflow only: wait for npm to serve provenance attestations before verifying a release. No runtime change.

## 0.2.4

### Patch Changes

- e07f247: Point README screenshots at the v0.2.3 tag so they render on npm and GitHub and always show the documented state. No runtime change.

## 0.2.3

### Patch Changes

- 45e5cf3: Document the Auto and Manual slug sequence with screenshots from a Payload Admin fixture. No runtime change.

## 0.2.2

### Patch Changes

- 87b09ec: Ignore local Claude Code settings in the repository. No published package or runtime change.

## 0.2.1

### Patch Changes

- 5d78602: Rewrite the README "Why?" section to explain when to use this field instead of the built-in slug field.

## 0.2.0

### Minor Changes

- bafde24: Ship English-only admin strings. Remove the `slugFieldTranslations` export; override labels for any locale through `i18n.translations` in the Payload config.

## 0.1.2

### Patch Changes

- b56dc63: Cancel pending automatic slug updates when the editor changes the slug or disables the field.

## [0.1.1] - 2026-11-25

Released through GitHub Actions with npm provenance. The code is unchanged from 0.1.0.

## [0.1.0] - 2026-11-24

First public release.

- `slugField({ source, slugify?, localized?, modeToggle? })` adds a unique `slug` field. It is filled from `source` while empty, in the admin and on the server; a submitted slug is normalized and kept.
- `modeToggle: true` adds a persisted `slugMode` (`auto` or `manual`) and an Auto/Manual toggle. Auto regenerates the slug from `source` on every save.
- Slugs that normalize to empty are rejected.
- Admin component computes the slug client-side as you type, with a generate icon inside the input.
- `slug()` plugin registers admin translations (en, pl, de). The field works without it and falls back to English; the plugin is required only for a custom `slugify`.
- Optional custom `slugify`, previewed in the admin through an endpoint that `slug()` registers.
