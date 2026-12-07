import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sqliteAdapter } from "@payloadcms/db-sqlite";
import {
  buildConfig,
  type CollectionConfig,
  createLocalReq,
  type Field,
  getPayload,
  type Payload,
} from "payload";

import { generateSlug, slug, slugField } from "../src/exports/index.js";

type Level = { kind: "group" | "tab"; localized: boolean };

// Every combination of named groups and named tabs in which the slug is localized only through
// an ancestor, at one to three levels of nesting.
const nestingMatrix: Array<[string, Level[]]> = [
  ["group", [{ kind: "group", localized: true }]],
  ["tab", [{ kind: "tab", localized: true }]],
  [
    "group>group",
    [
      { kind: "group", localized: true },
      { kind: "group", localized: false },
    ],
  ],
  [
    "group>tab",
    [
      { kind: "group", localized: true },
      { kind: "tab", localized: false },
    ],
  ],
  [
    "tab>group",
    [
      { kind: "tab", localized: true },
      { kind: "group", localized: false },
    ],
  ],
  [
    "tab>tab",
    [
      { kind: "tab", localized: true },
      { kind: "tab", localized: false },
    ],
  ],
  [
    "plain group>localized group",
    [
      { kind: "group", localized: false },
      { kind: "group", localized: true },
    ],
  ],
  [
    "plain tab>localized tab",
    [
      { kind: "tab", localized: false },
      { kind: "tab", localized: true },
    ],
  ],
  [
    "plain>localized>plain",
    [
      { kind: "group", localized: false },
      { kind: "tab", localized: true },
      { kind: "group", localized: false },
    ],
  ],
  [
    "localized>plain>plain",
    [
      { kind: "group", localized: true },
      { kind: "group", localized: false },
      { kind: "tab", localized: false },
    ],
  ],
];

const levelNames = (levels: Level[]) => levels.map((_, index) => `l${index}`);

const nestedCollection = (index: number, levels: Level[]) => {
  const names = levelNames(levels);
  let fields: Field[] = [
    { name: "title", type: "text" },
    slugField({ source: `${names.join(".")}.title`, modeToggle: true }),
  ];
  for (let level = levels.length - 1; level >= 0; level -= 1) {
    const { kind, localized } = levels[level] as Level;
    const name = names[level] as string;
    fields = [
      kind === "group"
        ? { name, type: "group", localized, fields }
        : { type: "tabs", tabs: [{ name, localized, fields }] },
    ];
  }
  return { slug: `nested-${index}`, versions: { drafts: true }, fields } as CollectionConfig;
};

const nestedData = (levels: Level[], title?: string) =>
  levelNames(levels)
    .reverse()
    .reduce<Record<string, unknown>>((inner, name) => ({ [name]: inner }), { title });

const nestedSlug = (levels: Level[], doc: Record<string, unknown>) =>
  levelNames(levels).reduce<unknown>(
    (node, name) => (node as Record<string, unknown> | undefined)?.[name],
    doc,
  ) as { slug?: string } | undefined;

// Locale rules come from the request locale, so a custom slugify mirrors the built-in result.
const localeAwareSlugify = ({
  req,
  valueToSlugify,
}: {
  req: { locale?: string | null };
  valueToSlugify: unknown;
}) => generateSlug(String(valueToSlugify ?? ""), { locale: req.locale ?? undefined }) || undefined;

const customCollections: CollectionConfig[] = [
  {
    slug: "custom-group",
    fields: [
      {
        name: "content",
        type: "group",
        localized: true,
        fields: [
          { name: "title", type: "text" },
          slugField({ source: "content.title", slugify: localeAwareSlugify }),
        ],
      },
    ],
  },
  {
    slug: "custom-tab",
    fields: [
      {
        type: "tabs",
        tabs: [
          {
            name: "content",
            localized: true,
            fields: [
              { name: "title", type: "text" },
              slugField({ source: "content.title", slugify: localeAwareSlugify }),
            ],
          },
        ],
      },
    ],
  },
  {
    slug: "custom-plain",
    fields: [
      { name: "title", type: "text", localized: true },
      slugField({
        source: "title",
        slugify: ({ valueToSlugify }) => generateSlug(String(valueToSlugify)),
      }),
    ],
  },
];

const dir = mkdtempSync(join(tmpdir(), "payload-slug-"));
let payload: Payload;

beforeAll(async () => {
  const config = await buildConfig({
    secret: "test-secret",
    plugins: [slug()],
    db: sqliteAdapter({ client: { url: `file:${join(dir, "db.sqlite")}` }, push: true }),
    typescript: { autoGenerate: false },
    collections: [
      {
        slug: "pages",
        versions: { drafts: true },
        fields: [
          { name: "title", type: "text" },
          { name: "summary", type: "text" },
          slugField({ source: "title", modeToggle: true }),
        ],
      },
      {
        slug: "nested-pages",
        versions: { drafts: true },
        fields: [
          {
            name: "hero",
            type: "group",
            fields: [{ name: "title", type: "text" }],
          },
          {
            name: "seo",
            type: "group",
            fields: [slugField({ source: "hero.title", modeToggle: true })],
          },
        ],
      },
      {
        slug: "posts",
        fields: [{ name: "title", type: "text" }, slugField({ source: "title" })],
      },
      {
        slug: "live-pages",
        fields: [
          { name: "title", type: "text" },
          { name: "summary", type: "text" },
          slugField({ source: "title", modeToggle: true }),
        ],
      },
      {
        slug: "localized-pages",
        versions: { drafts: true },
        fields: [
          { name: "title", type: "text", localized: true },
          slugField({ source: "title", localized: true, modeToggle: true }),
        ],
      },
      {
        slug: "direct-localized",
        versions: { drafts: true },
        fields: [
          { name: "title", type: "text", localized: true },
          slugField({ source: "title", localized: true, modeToggle: true }),
        ],
      },
      {
        slug: "group-localized",
        versions: { drafts: true },
        fields: [
          {
            name: "content",
            type: "group",
            localized: true,
            fields: [{ name: "title", type: "text" }, slugField({ source: "content.title" })],
          },
        ],
      },
      {
        slug: "group-localized-auto",
        versions: { drafts: true },
        fields: [
          {
            name: "content",
            type: "group",
            localized: true,
            fields: [
              { name: "title", type: "text" },
              slugField({ source: "content.title", modeToggle: true }),
            ],
          },
        ],
      },
      {
        slug: "tab-localized",
        versions: { drafts: true },
        fields: [
          {
            type: "tabs",
            tabs: [
              {
                name: "content",
                localized: true,
                fields: [{ name: "title", type: "text" }, slugField({ source: "content.title" })],
              },
            ],
          },
        ],
      },
      {
        slug: "group-in-group-localized",
        versions: { drafts: true },
        fields: [
          {
            name: "outer",
            type: "group",
            localized: true,
            fields: [
              {
                name: "inner",
                type: "group",
                fields: [
                  { name: "title", type: "text" },
                  slugField({ source: "outer.inner.title" }),
                ],
              },
            ],
          },
        ],
      },
      {
        slug: "not-localized",
        fields: [{ name: "title", type: "text", localized: true }, slugField({ source: "title" })],
      },
      ...customCollections,
      ...nestingMatrix.map(([, levels], index) => nestedCollection(index, levels)),
    ],
    localization: { locales: ["en", "fr", "de"], defaultLocale: "en", fallback: true },
  });
  payload = await getPayload({ config });
});

afterAll(async () => {
  await payload.destroy();
  rmSync(dir, { recursive: true, force: true });
});

const create = (data: Record<string, unknown>, draft = false) =>
  payload.create({
    collection: "pages",
    data: { ...(draft ? {} : { _status: "published" }), ...data } as never,
    draft,
  });

describe("slugField with Payload and a real database", () => {
  it("adopts an existing collection without rewriting a persisted public slug", async () => {
    const adoptionDir = mkdtempSync(join(dir, "adoption-"));
    const databaseURL = `file:${join(adoptionDir, "adoption.sqlite")}`;
    let nativePayload: Payload | undefined;
    let adoptedPayload: Payload | undefined;
    try {
      const nativeConfig = await buildConfig({
        secret: "test-secret",
        db: sqliteAdapter({ client: { url: databaseURL }, push: true }),
        typescript: { autoGenerate: false },
        collections: [
          {
            slug: "adopted-pages",
            fields: [
              { name: "title", type: "text" },
              { name: "summary", type: "text" },
              {
                name: "slugMode",
                type: "select",
                defaultValue: "auto",
                options: ["auto", "manual"],
              },
              { name: "slug", type: "text", required: true, unique: true, index: true },
            ],
          },
        ],
      });
      nativePayload = await getPayload({ config: nativeConfig, key: "adoption-native" });
      const existing = await nativePayload.create({
        collection: "adopted-pages" as never,
        data: {
          title: "Original adoption title",
          summary: "before plugin installation",
          slugMode: "auto",
          slug: "established-public-url",
        } as never,
      });
      await nativePayload.destroy();
      nativePayload = undefined;

      const pluginConfig = await buildConfig({
        secret: "test-secret",
        plugins: [slug()],
        db: sqliteAdapter({ client: { url: databaseURL }, push: true }),
        typescript: { autoGenerate: false },
        collections: [
          {
            slug: "adopted-pages",
            fields: [
              { name: "title", type: "text" },
              { name: "summary", type: "text" },
              slugField({ source: "title", modeToggle: true }),
            ],
          },
        ],
      });
      adoptedPayload = await getPayload({ config: pluginConfig, key: "adoption-plugin" });
      const updated = await adoptedPayload.update({
        collection: "adopted-pages" as never,
        id: existing.id,
        data: { title: "Edited after installation", summary: "after" } as never,
      });
      expect(updated.slug).toBe("established-public-url");
      expect(updated.slugMode).toBe("auto");
    } finally {
      if (nativePayload) await nativePayload.destroy();
      if (adoptedPayload) await adoptedPayload.destroy();
      rmSync(adoptionDir, { recursive: true, force: true });
    }
  });

  it("generates drafts from the source and keeps published slugs stable on title edits", async () => {
    const doc = await create({ title: "Hello World" });
    expect(doc.slug).toBe("hello-world");
    expect(doc.slugMode).toBe("auto");
    const updated = await payload.update({
      collection: "pages",
      id: doc.id,
      data: { title: "New Title" },
    });
    expect(updated.slug).toBe("hello-world");

    const draft = await create({ title: "Draft One" }, true);
    const changedDraft = await payload.update({
      collection: "pages",
      id: draft.id,
      data: { title: "Draft Two" },
      draft: true,
      autosave: true,
    });
    expect(changedDraft.slug).toBe("draft-two");
    const published = await payload.update({
      collection: "pages",
      id: draft.id,
      data: { _status: "published" },
    });
    expect(published._status).toBe("published");
    expect(published.slug).toBe("draft-two");
  });

  it("keeps incomplete drafts usable and rejects first publication while the placeholder remains", async () => {
    const draft = await create({}, true);
    const placeholder = draft.slug;
    expect(draft._status).toBe("draft");
    expect(placeholder).toMatch(/^__payload-slug-draft__-[0-9a-f]{8}-[0-9a-f-]{27}$/i);

    const autosaved = await payload.update({
      collection: "pages",
      id: draft.id,
      data: { summary: "Still incomplete" },
      draft: true,
      autosave: true,
    });
    expect(autosaved.slug).toBe(placeholder);
    expect(autosaved._status).toBe("draft");

    await expect(
      payload.update({
        collection: "pages",
        id: draft.id,
        data: { _status: "published" },
      }),
    ).rejects.toThrow();

    const stillDraft = await payload.findByID({
      collection: "pages",
      id: draft.id,
      draft: true,
      overrideAccess: true,
    });
    expect(stillDraft._status).toBe("draft");
    expect(stillDraft.slug).toBe(placeholder);
  });

  it("replaces the draft placeholder after the source arrives and before publishing", async () => {
    const draft = await create({}, true);
    const placeholder = draft.slug;
    const updated = await payload.update({
      collection: "pages",
      id: draft.id,
      data: { title: "Added Later" },
      draft: true,
    });
    expect(updated.slug).toBe("added-later");
    expect(updated.slug).not.toBe(placeholder);

    const published = await payload.update({
      collection: "pages",
      id: draft.id,
      data: { _status: "published" },
    });
    expect(published.slug).toBe("added-later");
  });

  it("rejects the exact legacy document-ID placeholder at first publication", async () => {
    const draft = await create({}, true);
    const legacyPlaceholder = `draft-${draft.id}`;
    await payload.update({
      collection: "pages",
      id: draft.id,
      data: { slug: legacyPlaceholder },
      draft: true,
    });

    await expect(
      payload.update({
        collection: "pages",
        id: draft.id,
        data: { _status: "published" },
      }),
    ).rejects.toThrow();
  });

  it("does not mistake an ordinary draft-prefixed manual slug for a placeholder", async () => {
    const draft = await create({ slugMode: "manual", slug: "draft-custom" }, true);
    const published = await payload.update({
      collection: "pages",
      id: draft.id,
      data: { _status: "published" },
    });
    expect(published.slug).toBe("draft-custom");
  });

  it("preserves a valid Manual slug on first publication", async () => {
    const draft = await create({ title: "A Source", slugMode: "manual", slug: "Manual URL" }, true);
    expect(draft.slug).toBe("manual-url");
    const published = await payload.update({
      collection: "pages",
      id: draft.id,
      data: { _status: "published" },
    });
    expect(published.slug).toBe("manual-url");
    expect(published.slugMode).toBe("manual");
  });

  it("preserves an existing published slug on unrelated updates and permits an explicit slug edit", async () => {
    const doc = await create({ title: "Stable Title", summary: "Before" });
    const unrelated = await payload.update({
      collection: "pages",
      id: doc.id,
      data: { summary: "After" },
    });
    expect(unrelated.slug).toBe("stable-title");

    const explicit = await payload.update({
      collection: "pages",
      id: doc.id,
      data: { slug: "New Public URL" },
    });
    expect(explicit.slug).toBe("new-public-url");
  });

  it("restores a published version without changing the established slug", async () => {
    const doc = await create({ title: "Version Baseline", summary: "Original" });
    await payload.update({
      collection: "pages",
      id: doc.id,
      data: { title: "Version Changed", summary: "Updated" },
    });

    const versions = await payload.findVersions({
      collection: "pages",
      where: { parent: { equals: doc.id } },
      overrideAccess: true,
    });
    const baseline = versions.docs.find((version) => version.version.title === "Version Baseline");
    expect(baseline).toBeDefined();
    if (!baseline) throw new Error("Expected the baseline version to exist");

    const restored = await payload.restoreVersion({
      collection: "pages",
      id: baseline.id,
      overrideAccess: true,
    });
    expect(restored._status).toBe("published");
    expect(restored.title).toBe("Version Baseline");
    expect(restored.slug).toBe("version-baseline");
  });

  it("keeps established slugs stable in collections without a draft lifecycle", async () => {
    const doc = await payload.create({
      collection: "live-pages",
      data: { title: "Initial Live Title", summary: "before" },
    });
    expect(doc.slug).toBe("initial-live-title");
    expect(doc._status).toBeUndefined();

    const updated = await payload.update({
      collection: "live-pages",
      id: doc.id,
      data: { title: "Changed Live Title", summary: "after" },
    });
    expect(updated.slug).toBe("initial-live-title");

    await payload.update({
      collection: "live-pages",
      id: doc.id,
      data: { slugMode: "manual" },
    });
    const returnedToAuto = await payload.update({
      collection: "live-pages",
      id: doc.id,
      data: { slugMode: "auto" },
    });
    expect(returnedToAuto.slug).toBe("changed-live-title");
  });

  it("resolves and persists nested source and slug fields", async () => {
    const doc = await payload.create({
      collection: "nested-pages",
      draft: true,
      data: { hero: { title: "Nested One" }, seo: { slugMode: "auto" } },
    });
    expect(doc.seo.slug).toBe("nested-one");

    const updated = await payload.update({
      collection: "nested-pages",
      id: doc.id,
      draft: true,
      data: { hero: { title: "Nested Two" } },
    });
    expect(updated.seo.slug).toBe("nested-two");
  });

  it("keeps and normalizes a manual slug when the source changes", async () => {
    const doc = await create({ title: "Manual Doc", slugMode: "manual", slug: "My Custom Slug" });
    expect(doc.slug).toBe("my-custom-slug");
    const updated = await payload.update({
      collection: "pages",
      id: doc.id,
      data: { title: "Other" },
    });
    expect(updated.slug).toBe("my-custom-slug");
  });

  it("rejects a manual slug that normalizes to empty", async () => {
    await expect(create({ title: "x", slugMode: "manual", slug: "!!!" })).rejects.toThrow();
  });

  it("fails on a duplicate slug through the unique constraint", async () => {
    await create({ title: "Duplicate" });
    await expect(create({ title: "Duplicate" })).rejects.toThrow();
  });

  it("gives a draft without a source a unique placeholder", async () => {
    const a = await create({}, true);
    const b = await create({}, true);
    expect(a.slug).toMatch(/^__payload-slug-draft__-/);
    expect(b.slug).not.toBe(a.slug);
  });

  it("without modeToggle fills an empty slug and then leaves it alone", async () => {
    const doc = await payload.create({ collection: "posts", data: { title: "First Post" } });
    expect(doc.slug).toBe("first-post");
    expect("slugMode" in doc).toBe(false);
    const renamed = await payload.update({
      collection: "posts",
      id: doc.id,
      data: { title: "Renamed" },
    });
    expect(renamed.slug).toBe("first-post");
    const custom = await payload.create({
      collection: "posts",
      data: { title: "Another", slug: "My Own" },
    });
    expect(custom.slug).toBe("my-own");
  });

  it("keeps localized slugs and Auto/Manual modes independent across locales", async () => {
    const doc = await payload.create({
      collection: "localized-pages",
      locale: "en",
      data: { _status: "published", title: "English title", slugMode: "auto" },
    });
    expect(doc.slug).toBe("english-title");

    const french = await payload.update({
      collection: "localized-pages",
      id: doc.id,
      locale: "fr",
      fallbackLocale: false,
      data: { title: "Titre français", slugMode: "manual", slug: "manuel-fr" },
    });
    expect(french.slug).toBe("manuel-fr");
    expect(french.slugMode).toBe("manual");

    const english = await payload.findByID({
      collection: "localized-pages",
      id: doc.id,
      locale: "en",
      fallbackLocale: false,
    });
    expect(english.slug).toBe("english-title");
    expect(english.slugMode).toBe("auto");

    const englishUpdated = await payload.update({
      collection: "localized-pages",
      id: doc.id,
      locale: "en",
      fallbackLocale: false,
      data: { title: "Changed English title" },
    });
    expect(englishUpdated.slug).toBe("english-title");

    const frenchUpdated = await payload.update({
      collection: "localized-pages",
      id: doc.id,
      locale: "fr",
      fallbackLocale: false,
      data: { title: "Autre titre français" },
    });
    expect(frenchUpdated.slug).toBe("manuel-fr");

    await expect(
      payload.create({
        collection: "localized-pages",
        locale: "fr",
        fallbackLocale: false,
        data: { _status: "published", title: "Duplicated title", slug: "english-title" },
      }),
    ).resolves.toBeDefined();
  });

  it("does not publish another locale while a localized draft placeholder remains", async () => {
    const draft = await payload.create({
      collection: "localized-pages",
      locale: "en",
      draft: true,
      data: {},
    });
    const englishPlaceholder = draft.slug;

    const frenchDraft = await payload.update({
      collection: "localized-pages",
      id: draft.id,
      locale: "fr",
      fallbackLocale: false,
      draft: true,
      data: { title: "Une page française" },
    });
    expect(frenchDraft.slug).toBe("une-page-francaise");

    await expect(
      payload.update({
        collection: "localized-pages",
        id: draft.id,
        locale: "fr",
        data: { _status: "published" },
      }),
    ).rejects.toThrow();

    const englishUnchanged = await payload.findByID({
      collection: "localized-pages",
      id: draft.id,
      locale: "en",
      fallbackLocale: false,
      draft: true,
    });
    expect(englishUnchanged.slug).toBe(englishPlaceholder);
    expect(englishUnchanged._status).toBe("draft");
  });

  it("keeps read fallback separate from stored localized slugs", async () => {
    const doc = await payload.create({
      collection: "localized-pages",
      locale: "en",
      data: { _status: "published", title: "English only" },
    });
    const withoutFallback = await payload.findByID({
      collection: "localized-pages",
      id: doc.id,
      locale: "fr",
      fallbackLocale: false,
    });
    const withFallback = await payload.findByID({
      collection: "localized-pages",
      id: doc.id,
      locale: "fr",
      fallbackLocale: "en",
    });
    expect(withoutFallback.slug).toBeUndefined();
    expect(withFallback.slug).toBe("english-only");

    const frenchUpdate = await payload.update({
      collection: "localized-pages",
      id: doc.id,
      locale: "fr",
      fallbackLocale: "en",
      data: { title: "Titre français" },
    });
    expect(frenchUpdate.slug).toBe("titre-francais");

    const englishAfter = await payload.findByID({
      collection: "localized-pages",
      id: doc.id,
      locale: "en",
      fallbackLocale: false,
    });
    expect(englishAfter.slug).toBe("english-only");
  });

  it("generates Auto draft slugs independently while preserving a Manual locale", async () => {
    const draft = await payload.create({
      collection: "localized-pages",
      locale: "en",
      draft: true,
      data: { title: "First English title" },
    });
    const french = await payload.update({
      collection: "localized-pages",
      id: draft.id,
      locale: "fr",
      fallbackLocale: false,
      draft: true,
      data: { title: "Premier titre français", slugMode: "manual", slug: "manuel-fr" },
    });
    expect(french.slug).toBe("manuel-fr");

    const changedEnglish = await payload.update({
      collection: "localized-pages",
      id: draft.id,
      locale: "en",
      fallbackLocale: false,
      draft: true,
      data: { title: "Updated English title" },
    });
    expect(changedEnglish.slug).toBe("updated-english-title");

    const changedFrench = await payload.update({
      collection: "localized-pages",
      id: draft.id,
      locale: "fr",
      fallbackLocale: false,
      draft: true,
      data: { title: "Second French title" },
    });
    expect(changedFrench.slug).toBe("manuel-fr");
  });
});

type SlugDoc = {
  id?: number | string;
  slug?: string | null;
  content?: { slug?: string | null } | null;
  outer?: { inner?: { slug?: string | null } | null } | null;
};

describe("effective slug localization", () => {
  const cases = [
    ["direct field", "direct-localized", (v: string) => ({ title: v }), (d: SlugDoc) => d.slug],
    [
      "named group",
      "group-localized",
      (v: string) => ({ content: { title: v } }),
      (d: SlugDoc) => d.content?.slug,
    ],
    [
      "named tab",
      "tab-localized",
      (v: string) => ({ content: { title: v } }),
      (d: SlugDoc) => d.content?.slug,
    ],
    [
      "nested group",
      "group-in-group-localized",
      (v: string) => ({ outer: { inner: { title: v } } }),
      (d: SlugDoc) => d.outer?.inner?.slug,
    ],
  ] as const;

  for (const [label, collection, data, read] of cases) {
    it(`uses German rules for a slug localized through a ${label}`, async () => {
      const doc = await payload.create({
        collection: collection as never,
        locale: "de",
        fallbackLocale: false,
        data: data("Übung") as never,
      });
      expect(read(doc)).toBe("uebung");
      const english = await payload.update({
        collection: collection as never,
        id: doc.id,
        locale: "en",
        fallbackLocale: false,
        data: data("Übung") as never,
      });
      expect(read(english)).toBe("ubung");
    });
  }

  it("keeps a truly non-localized slug independent of the request locale", async () => {
    const doc = await payload.create({
      collection: "not-localized",
      locale: "de",
      fallbackLocale: false,
      data: { title: "Übung" },
    });
    expect(doc.slug).toBe("ubung");
  });

  it("treats draft placeholders as locale-scoped when localization is inherited", async () => {
    const english = await payload.create({
      collection: "group-localized-auto",
      locale: "en",
      draft: true,
      data: {},
    });
    expect(english.content?.slug).toMatch(/^__payload-slug-draft__-[0-9a-f-]{36}-en$/);

    // A localized-only placeholder is regenerated once its own locale supplies a source.
    const completed = await payload.update({
      collection: "group-localized-auto",
      id: english.id,
      locale: "en",
      fallbackLocale: false,
      draft: true,
      data: { content: { title: "Übung" } },
    });
    expect(completed.content?.slug).toBe("ubung");
  });
});

describe("inherited localization across nested groups and named tabs", () => {
  nestingMatrix.forEach(([label, levels], index) => {
    const collection = `nested-${index}`;

    it(`${label}: uses locale rules and keeps locales independent`, async () => {
      const german = await payload.create({
        collection: collection as never,
        locale: "de",
        fallbackLocale: false,
        data: nestedData(levels, "Übung") as never,
      });
      expect(nestedSlug(levels, german)?.slug).toBe("uebung");
      const english = await payload.update({
        collection: collection as never,
        id: german.id,
        locale: "en",
        fallbackLocale: false,
        data: nestedData(levels, "Übung") as never,
      });
      expect(nestedSlug(levels, english)?.slug).toBe("ubung");
    });

    it(`${label}: blocks publishing while another locale holds a placeholder`, async () => {
      const german = await payload.create({
        collection: collection as never,
        locale: "de",
        draft: true,
        data: nestedData(levels) as never,
      });
      await payload.update({
        collection: collection as never,
        id: german.id,
        locale: "en",
        fallbackLocale: false,
        draft: true,
        data: nestedData(levels, "English title") as never,
      });
      const publish = () =>
        payload.update({
          collection: collection as never,
          id: german.id,
          locale: "en",
          fallbackLocale: false,
          data: { _status: "published" } as never,
        });
      await expect(publish()).rejects.toMatchObject({
        data: { errors: [{ message: expect.stringContaining("Complete each draft locale") }] },
      });

      await payload.update({
        collection: collection as never,
        id: german.id,
        locale: "de",
        fallbackLocale: false,
        draft: true,
        data: nestedData(levels, "Deutscher Titel") as never,
      });
      const published = await publish();
      expect(nestedSlug(levels, published)?.slug).toBe("english-title");
    });
  });

  describe("drafts created before inherited localization was recognized", () => {
    const levels = nestingMatrix[0]?.[1] as Level[];
    const legacyPlaceholder = () => `__payload-slug-draft__-${crypto.randomUUID()}`;

    // Reproduces the stored shape of those drafts: the hook, not the database, added the suffix.
    const writeStoredSlug = async (id: number | string, locale: string, value: string) => {
      const req = await createLocalReq({ locale }, payload);
      const versions = await payload.db.findVersions({
        collection: "nested-0" as never,
        limit: 1,
        locale,
        req,
        sort: "-updatedAt",
        where: { parent: { equals: id } },
      });
      const latest = JSON.parse(JSON.stringify(versions.docs[0]));
      await payload.db.updateVersion({
        collection: "nested-0" as never,
        id: latest.id,
        locale,
        req,
        versionData: {
          ...latest,
          version: { ...latest.version, l0: { [locale]: { ...latest.version.l0, slug: value } } },
        } as never,
      });
    };

    const legacyDraft = async (locale: string) => {
      const draft = await payload.create({
        collection: "nested-0" as never,
        locale,
        draft: true,
        data: nestedData(levels) as never,
      });
      await writeStoredSlug(draft.id, locale, legacyPlaceholder());
      return draft.id;
    };
    const publish = (id: number | string, locale: string, data: Record<string, unknown> = {}) =>
      payload.update({
        collection: "nested-0" as never,
        id,
        locale,
        fallbackLocale: false,
        data: { ...data, _status: "published" } as never,
      });

    it("replaces an unsuffixed placeholder from a source in Auto mode", async () => {
      const id = await legacyDraft("en");
      const published = await publish(id, "en", nestedData(levels, "Real title"));
      expect(nestedSlug(levels, published)?.slug).toBe("real-title");
    });

    it("refuses to publish an unsuffixed placeholder as a Manual slug", async () => {
      const id = await legacyDraft("en");
      await expect(publish(id, "en", { l0: { slugMode: "manual" } })).rejects.toMatchObject({
        data: { errors: [{ message: expect.stringContaining("temporary draft slug") }] },
      });
    });

    it("blocks publishing a locale while another holds an unsuffixed placeholder", async () => {
      const id = await legacyDraft("de");
      await payload.update({
        collection: "nested-0" as never,
        id,
        locale: "en",
        fallbackLocale: false,
        draft: true,
        data: nestedData(levels, "English title") as never,
      });
      await expect(publish(id, "en")).rejects.toMatchObject({
        data: { errors: [{ message: expect.stringContaining("Complete each draft locale") }] },
      });
    });

    it("keeps genuine manual slugs that merely resemble placeholders", async () => {
      const draft = await payload.create({
        collection: "nested-0" as never,
        locale: "en",
        draft: true,
        data: { l0: { title: "Custom", slugMode: "manual", slug: "draft-custom" } } as never,
      });
      const published = await publish(draft.id, "en");
      expect(nestedSlug(levels, published)?.slug).toBe("draft-custom");
    });
  });
});

describe("Admin preview endpoint matches persisted slugs", () => {
  const endpoint = () => {
    const found = payload.config.endpoints.find((each) => each.path === "/payload-slug/slugify");
    if (!found) throw new Error("slugify endpoint is not registered");
    return found.handler;
  };

  const preview = async (collection: string, fieldPath: string, locale: string, value: string) => {
    const req = await createLocalReq({ user: { id: 1, collection: "users" } as never }, payload);
    const body = JSON.stringify({
      collection,
      fieldPath,
      valueToSlugify: value,
      data: {},
      locale,
      "fallback-locale": null,
    });
    Object.assign(req, {
      body: new Response(body).body,
      headers: new Headers({ "content-length": String(body.length) }),
    });
    const response = await endpoint()(req);
    return { status: response.status, slug: ((await response.json()) as { slug?: string }).slug };
  };

  const cases = [
    ["named group", "custom-group", "custom-group.content.slug", { content: { title: "Übung" } }],
    ["named tab", "custom-tab", "custom-tab.content.slug", { content: { title: "Übung" } }],
  ] as const;

  for (const [label, collection, fieldPath, data] of cases) {
    for (const locale of ["de", "en"] as const) {
      it(`${label} (${locale}): endpoint preview equals the saved slug`, async () => {
        const previewed = await preview(collection, fieldPath, locale, "Übung");
        const saved = await payload.create({
          collection: collection as never,
          locale,
          fallbackLocale: false,
          data: data as never,
        });
        expect(previewed.status).toBe(200);
        expect(previewed.slug).toBe(locale === "de" ? "uebung" : "ubung");
        expect((saved as SlugDoc).content?.slug).toBe(previewed.slug);
      });
    }
  }

  it("keeps a non-localized custom slug independent of the locale", async () => {
    const previewed = await preview("custom-plain", "custom-plain.slug", "de", "Übung");
    const saved = await payload.create({
      collection: "custom-plain" as never,
      locale: "de",
      data: { title: "Übung" } as never,
    });
    expect(previewed.slug).toBe("ubung");
    expect((saved as SlugDoc).slug).toBe("ubung");
  });

  it("still rejects an unauthenticated preview request", async () => {
    const req = await createLocalReq({}, payload);
    Object.assign(req, { body: new Response("{}").body, headers: new Headers() });
    const response = await endpoint()(req);
    expect(response.status).toBe(401);
  });
});
