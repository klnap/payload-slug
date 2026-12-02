# Payload Slug playground

This native Payload application shows live slug generation, server-side normalization, persisted Auto/Manual mode, nested source fields, and locale-specific values. It uses the local `@klnap/payload-slug` workspace package and SQLite; no external services or containers are required.

## Startup

Use a Node.js release in the package's declared engine range (`^22.23.5 || ^24.22.3 || >=26.13.1`) and Bun 1.4.5, as pinned by the package's `packageManager` field. The checked-in example was also exercised with Bun 1.4.4. From the package root:

```sh
bun install
bun run dev
```

Payload Admin is at `http://localhost:4200/admin`. Set `SLUG_PORT` to another fixed port if 4200 is occupied. Startup prepares a local-only `.env`, the package build and stylesheet, Payload's import map and types, then starts Next.js and a package watcher. SQLite data lives under ignored `example/payload/data/payload.db`. The generated credentials and email outbox are synthetic and local to this fixture; do not reuse them in a deployed application.

## Fixtures and scenarios

Run `bun run seed` once to create a local admin and sample content. It is idempotent by stable synthetic slugs and leaves existing records unchanged. The generated admin password is stored in ignored `example/payload/.env`; local email stays in `example/payload/data/email-outbox/`.

- **Articles**: type a title and watch the empty slug preview follow it. Save a draft and change its title to see Auto update before publication. Switch to Manual, set a value, then change the title; the manual slug stays fixed and Generate uses the current source. Published source-only updates preserve the stored slug.
- **Case studies**: the slug source is the nested `hero.title` document field while the slug itself remains at the document root.
- **Stories**: edit English and French title/slug values independently and inspect the localized Auto/Manual control. Its asynchronous custom slugifier prefixes the active locale; a title containing “slow” delays preview so you can verify that stale responses do not replace the current locale value. Each locale stores its own value and mode.
- Try punctuation-only manual input to observe server validation. Reopen a saved document to inspect persisted slugs.

## Local package and watch mode

The Bun workspace gives the Payload app a filesystem symlink to this package, preserving the package's public exports and shared Payload/React versions after reinstall. The staged watcher rebuilds TypeScript, declarations and CSS, then promotes finished artifacts. A failed compilation retains the last usable distribution and resumes after the source is fixed. The library has no separate Sass pipeline.

Press Ctrl-C to stop Payload and the watcher. SQLite records persist across restarts. No database reset command is provided.
