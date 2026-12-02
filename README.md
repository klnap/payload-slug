# `@klnap/payload-slug`

Localized Payload slug fields with nested source paths and persisted Auto/Manual control. With `modeToggle: true`, Auto preserves a published slug when only its source changes.

## Installation

```bash
npm install @klnap/payload-slug
```

## Quick start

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

`slugField()` supplies the field, Admin component, and server save hook. Built-in preview and saving work without plugin registration. Add `slug()` for English Admin labels and the authenticated preview endpoint for custom slugifiers. Custom callbacks still run on server saves without `slug()`, but cannot be previewed in the Admin.

```ts
import { buildConfig } from "payload";
import { slug } from "@klnap/payload-slug";

export default buildConfig({ plugins: [slug()] });
```

`generateSlug()` is a standalone utility:

```ts
import { generateSlug } from "@klnap/payload-slug";

generateSlug("Comment écrire une page", { locale: "fr" });
// "comment-ecrire-une-page"
```

## Why this package?

Payload's native slug field is sufficient when its source selection and regenerate control fit your workflow. In Payload 3.94.1, the native field also supports localization and custom slugification. This package adds persisted Auto/Manual state, nested dot-separated source paths, and a lifecycle that preserves established Auto slugs on source-only updates. Both implementations use Payload's native uniqueness and required-field behavior.

When published URL stability in the Admin matters, enable the persisted Auto/Manual choice. Without it, a form may submit its previewed slug along with source edits.

## Slug behavior

The Admin preview is feedback, not a reservation. The field hook determines the saved value. A source-only update changes the configured source while omitting `slug`. Omitting the source is separate from omitting `slug`. A direct API update may omit `slug`, while an Admin form may submit its previewed slug, so they can save differently.

| Operation                                      | No `modeToggle`                                                                                | Auto (`modeToggle: true`)                                                        | Manual (`modeToggle: true`)                                            |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Create with source                             | Generate when empty; normalize a submitted value.                                              | Generate from source.                                                            | Keep and normalize a supplied slug; empty is invalid.                  |
| Incomplete draft with no usable slug           | Create a unique placeholder.                                                                   | Create a unique placeholder.                                                     | A valid slug is required.                                              |
| Non-draft create without usable source or slug | Required validation fails.                                                                     | Required validation fails.                                                       | Required validation fails.                                             |
| Draft source update                            | Admin may submit its preview; direct update omitting `slug` preserves the stored value.        | Regenerate from the changed source.                                              | Preserve the slug.                                                     |
| First publication                              | Replace a recognized placeholder from source; fail validation if no valid slug results.        | Same; a valid stored slug is otherwise preserved unless generation is triggered. | Require a valid manual slug; reject an unchanged internal placeholder. |
| Published source-only update                   | Preserve when the server update omits `slug`; an Admin-submitted preview is an explicit value. | Preserve the published slug, including source edits in the Auto Admin.           | Preserve the slug.                                                     |
| Explicit non-empty slug update                 | Normalize and save.                                                                            | Save unless the operation also triggers Auto generation.                         | Normalize and save.                                                    |
| Explicit empty slug update                     | Request generation; if no source is usable, keep the existing slug.                            | Required validation fails when a stored slug exists.                             | Required validation fails.                                             |

Without `modeToggle`, the editable preview follows an empty or form-generated value; typing a slug stops following. With the toggle, Auto is read-only and previews drafts, while Manual is editable. Auto → Manual keeps the value; Manual → Auto requests generation and can intentionally change a published URL. Generate in Manual changes the form only. Your application owns redirects after intentional URL changes.

Without `modeToggle`, and in Auto mode, an incomplete draft with no usable slug receives a unique `__payload-slug-draft__-<UUID>` placeholder (localized values append `-<locale>`). Manual drafts require a valid slug before saving. On first publication Auto replaces its placeholder from that locale's source or validation fails. Publishing one locale is blocked while another locale still has a recognized draft placeholder. Exact legacy `draft-<UUID>` and `draft-<document-id>` forms are recognized during publication; ordinary values such as `draft-custom` are not. An unrelated update does not rewrite a historical published placeholder.

Localization stores slug and mode independently per locale. Payload fallback may display another locale's value, but it does not persist that fallback as the requested translation. Generate from a value available in the locale being saved. The custom preview uses the active locale and disables fallback. Payload also owns draft/version storage and restoration; its field hooks and native uniqueness validation still apply.

### Admin screenshots

![A new article with an automatically generated slug](https://github.com/klnap/payload-slug/raw/v0.2.3/docs/assets/slug-auto-create.png)

_A new document with an automatically generated slug._

![An article in Auto mode with its title and slug visible](https://github.com/klnap/payload-slug/raw/v0.2.3/docs/assets/slug-auto-follows-source.png)

_The title and slug are visible in Auto mode._

![An article in Manual mode with a custom slug](https://github.com/klnap/payload-slug/raw/v0.2.3/docs/assets/slug-manual-preserved.png)

_A custom slug in Manual mode._

## Configuration and examples

`slugField()` creates a required, unique, indexed text field named `slug`.

| Option       | Type                | Default            | Description                                                                           |
| ------------ | ------------------- | ------------------ | ------------------------------------------------------------------------------------- |
| `source`     | `string` (required) | —                  | Document-root path; dot paths support named objects and groups, not arrays or blocks. |
| `slugify`    | `SlugifyFunction`   | Built-in slugifier | Optional synchronous or asynchronous callback.                                        |
| `localized`  | `boolean`           | `false`            | Localizes the slug and, when enabled, its mode.                                       |
| `modeToggle` | `boolean`           | `false`            | Adds persisted `slugMode` (`auto` or `manual`), defaulting to Auto.                   |

For nested, localized values, localize the source field and slug field and enable localization in the Payload config:

```ts
import { buildConfig } from "payload";
import { slugField } from "@klnap/payload-slug";

export default buildConfig({
  localization: { locales: ["en", "fr"], defaultLocale: "en" },
  collections: [
    {
      slug: "pages",
      fields: [
        {
          name: "hero",
          type: "group",
          fields: [{ name: "title", type: "text", localized: true }],
        },
        slugField({ source: "hero.title", localized: true, modeToggle: true }),
      ],
    },
  ],
});
```

Payload read fallback may display another locale's value without storing it as the requested translation. PostgreSQL's localized unique index scopes values to `_locale`; duplicates in one locale fail, while the same slug in another locale is allowed. Other adapters follow their native Payload uniqueness semantics. Preview does not reserve a value, and the package does not add suffixes or manage redirects.

Content localization selects translated document values; Admin internationalization translates interface labels. `slug()` supplies English labels. Applications can override them in `i18n.translations.fr.slug.field`, for example with `modeManual: "Manuel"`.

### Custom slugification

The callback receives the source value, submitted form data, and Payload request. It can return a string or `undefined`, synchronously or asynchronously. Custom output is stored as returned, so return a non-empty URL-safe value. Manual values also pass through this callback on save; keep it deterministic and idempotent.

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

This example supports only `en` and `fr`, returns `undefined` for an empty normalized value or unsupported locale, and avoids adding its prefix twice:

```ts
import { generateSlug, slugField } from "@klnap/payload-slug";

slugField({
  source: "title",
  localized: true,
  slugify: async ({ valueToSlugify, req }) => {
    if (typeof valueToSlugify !== "string") return undefined;
    const locale = req.locale;
    if (locale !== "en" && locale !== "fr") return undefined;
    const normalized = generateSlug(valueToSlugify, { locale });
    if (!normalized) return undefined;
    const prefix = `${locale}-`;
    return normalized.startsWith(prefix) ? normalized : `${prefix}${normalized}`;
  },
});
```

Register `slug()` for Admin preview of custom callbacks. It adds the authenticated `POST /api/payload-slug/slugify` endpoint, which checks collection and field read access. The endpoint handles collection fields only; custom callbacks still run on Global saves. Request data is client-controlled and untrusted, and conditional access for a new unsaved document fails closed. Preview does not reserve uniqueness. `slugField()` and server-side callback execution work without `slug()`.

## Public API

The package root exports three functions and four types:

```ts
import type { Field, PayloadRequest, Plugin } from "payload";

export type SlugMode = "auto" | "manual";

export type SlugifyFunction = (args: {
  valueToSlugify: unknown;
  data: Record<string, unknown>;
  req: PayloadRequest;
}) => string | undefined | Promise<string | undefined>;

export type SlugFieldArgs = {
  source: string;
  slugify?: SlugifyFunction;
  localized?: boolean;
  modeToggle?: boolean;
};

export type GenerateSlugOptions = { locale?: string };

export declare const slugField: (args: SlugFieldArgs) => Field;
export declare function slug(): Plugin;
export declare const generateSlug: (source: string, options?: GenerateSlugOptions) => string;
```

## Compatibility

| Dependency                  | Declared range                                    | Versions verified in the project                                          |
| --------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------- |
| `payload`, `@payloadcms/ui` | `>=3.94.1 <4`                                     | Payload 3.94.1 and 3.94.2                                                 |
| `react`, `react-dom`        | `~19.0.9 \|\| ~19.1.10 \|\| ~19.2.9 \|\| ^19.3.1` | React 19.3.1                                                              |
| Node.js                     | `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1`           | 22.23.5, 24.22.3, and 26.13.1                                             |
| Bun development tooling     | `bun@1.4.5` in `packageManager`                   | The example was exercised with Bun 1.4.4                                  |
| Database adapters           | No adapter peer range                             | SQLite and PostgreSQL 16 tested; localized PostgreSQL uniqueness verified |

The Node.js range excludes releases outside those ranges; “newer” does not mean every later major version. Next.js is not a package peer dependency; the production fixture was verified with Next.js 16.4.6. The package is ESM-only. The Admin component imports CSS, so the consuming application's bundler must support CSS imports from dependencies. Field hooks support collections and Globals; the custom preview endpoint supports collections only.

## Performance

Three matched PostgreSQL runs measured the same SQL statement counts for native and plugin operations: 9 per create and 14 per update. Paired median differences ranged from −0.71 to +0.78 ms in those workloads; this is not a zero-overhead or universal latency claim. See [Performance](./docs/performance.md) for results and methodology.

## Documentation

- [Performance measurements and benchmark command](./docs/performance.md)
- [Local playground guide](./example/README.md)
- [Payload content localization](https://payloadcms.com/docs/configuration/localization)
- [Payload Admin internationalization](https://payloadcms.com/docs/configuration/i18n)
- [Payload native slug field](https://payloadcms.com/docs/fields/text#slug)
- [Payload custom components and import maps](https://payloadcms.com/docs/custom-components/overview#component-paths)
- [Security policy](./SECURITY.md)
- [Changelog](./CHANGELOG.md)
- [License](./LICENSE)

## License

MIT © klnap
