# @klnap/payload-slug

Slug fields for Payload CMS with live preview, automatic and manual modes, localization, and nested source paths.

**Maintenance status:** Feature development is complete. The API may change before 1.0. Pin an exact version and review changes before upgrading.

## Features

Per-locale persisted modes, live preview, custom slugification, and stable Auto slugs.

## Installation

```bash
bun add @klnap/payload-slug
# or
npm install @klnap/payload-slug
```

## Usage

```ts
import type { CollectionConfig } from "payload";
import { slugField } from "@klnap/payload-slug";

export const Posts: CollectionConfig = {
  slug: "posts",
  fields: [
    { name: "title", type: "text", required: true },
    slugField({ source: "title", modeToggle: true }),
  ],
};
```

Use `slugField()` for the field, Admin component, built-in preview, and save hook. Register `slug()` for English labels or custom preview; server callbacks work without it.

```ts
import type { Plugin } from "payload";
import { slug } from "@klnap/payload-slug";

const plugins: Plugin[] = [slug()];
```

Payload's native slug field also supports localization and custom slugification. This package adds persisted Auto/Manual control and nested paths.

## Slug behavior

| Configuration                 | Behavior                                                                                                                                      |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Default (`modeToggle: false`) | Editable preview follows the source until manually changed. Direct updates omitting `slug` preserve it; Admin may submit its preview.         |
| Auto (`modeToggle: true`)     | Draft source changes regenerate the slug. Source-only updates to published documents preserve the established slug.                           |
| Manual (`modeToggle: true`)   | The editor controls the slug; source changes do not regenerate it. Supplied values are normalized and an empty manual value fails validation. |

Auto is read-only in the Admin. Manual-to-Auto or an explicit API slug change can change a published URL; applications own redirects. Resolve each locale's draft placeholder before publishing. Preview does not reserve uniqueness; duplicate saves fail under adapter rules.

![A new article with an automatically generated slug](https://raw.githubusercontent.com/klnap/payload-slug/v0.2.3/docs/assets/slug-auto-create.png)

![An article in Auto mode with its title and slug visible](https://raw.githubusercontent.com/klnap/payload-slug/v0.2.3/docs/assets/slug-auto-follows-source.png)

![An article in Manual mode with a custom slug](https://raw.githubusercontent.com/klnap/payload-slug/v0.2.3/docs/assets/slug-manual-preserved.png)

## Configuration

`slugField()` creates a required, unique, indexed `slug` text field.

| Option       | Default  | Description                                                                                 |
| ------------ | -------- | ------------------------------------------------------------------------------------------- |
| `source`     | Required | Document-root field path. Dot paths support named groups and objects, not arrays or blocks. |
| `slugify`    | Built-in | Optional synchronous or asynchronous slugifier.                                             |
| `localized`  | `false`  | Localizes the slug and, when enabled, its mode.                                             |
| `modeToggle` | `false`  | Adds persisted `slugMode`, defaulting to Auto.                                              |

Localized slugs require Payload localization and an effectively localized source; `slug()` checks at initialization, while standalone `slugField()` checks before preview and save.

```ts
slugField({
  source: "hero.title",
  localized: true,
  modeToggle: true,
});
```

Values and modes are per locale; fallback display does not persist another translation. Uniqueness follows adapter semantics (PostgreSQL scopes localized values by locale). Override `slug()`'s English labels through `i18n.translations`.

### Custom slugification

Callbacks receive `valueToSlugify`, submitted `data`, and `req`. Return a non-empty URL-safe string or `undefined`; keep it deterministic and idempotent. Manual values also use the callback on save.

```ts
import { generateSlug, slugField } from "@klnap/payload-slug";

slugField({
  source: "title",
  slugify: ({ valueToSlugify }) => {
    if (typeof valueToSlugify !== "string") return undefined;
    const words = generateSlug(valueToSlugify).split("-");
    return words.filter((word) => !["a", "an", "the"].includes(word)).join("-") || undefined;
  },
});
```

Custom preview requires `slug()` and supports collections only. Its authenticated endpoint enforces collection and field read access; client data is untrusted and new-document conditional access fails closed. Global callbacks run on save, not preview.

`generateSlug()` can also be used independently:

```ts
import { generateSlug } from "@klnap/payload-slug";

generateSlug("Comment écrire une page", { locale: "fr" }); // "comment-ecrire-une-page"
```

## Public API

- `slugField(options)`
- `slug()`
- `generateSlug(source, options?)`

Types: `SlugFieldArgs`, `SlugifyFunction`, `SlugMode`, and `GenerateSlugOptions`; published declarations are authoritative.

## Compatibility

|                              | Declared support                                                                |
| ---------------------------- | ------------------------------------------------------------------------------- |
| Payload and `@payloadcms/ui` | `>=3.94.1 <4`                                                                   |
| React and React DOM          | `~19.0.9 \|\| ~19.1.10 \|\| ~19.2.9 \|\| ^19.3.1`                               |
| Node.js                      | `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1`                                         |
| Package format               | ESM only; Admin CSS must be supported by the application bundler.               |
| Database                     | SQLite and PostgreSQL verified; localized uniqueness follows adapter semantics. |

Collections and Globals support field saves; preview is collection-only. Next.js is not a peer dependency.

## Documentation

Matched PostgreSQL runs measured equal SQL counts and paired medians within 0.78 ms; this is not a zero-overhead guarantee. See [performance](./docs/performance.md) and the [playground guide](https://github.com/klnap/payload-slug/blob/main/example/README.md).

Payload docs: [localization](https://payloadcms.com/docs/configuration/localization), [Admin i18n](https://payloadcms.com/docs/configuration/i18n), [native slug](https://payloadcms.com/docs/fields/text#slug). Package: [security](./SECURITY.md), [changelog](./CHANGELOG.md), [MIT license](./LICENSE).
