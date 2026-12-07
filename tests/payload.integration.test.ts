import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sqliteAdapter } from "@payloadcms/db-sqlite";
import { buildConfig, getPayload, type Payload } from "payload";

import { slug, slugField } from "../src/exports/index.js";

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

  for (const [label, collection, build] of [
    ["named group", "group-localized", (title?: string) => ({ content: { title } })],
    ["named tab", "tab-localized", (title?: string) => ({ content: { title } })],
  ] as const) {
    it(`blocks publishing one locale while another locale of a ${label} holds a placeholder`, async () => {
      const german = await payload.create({
        collection,
        locale: "de",
        draft: true,
        data: build() as never,
      });
      await payload.update({
        collection,
        id: german.id,
        locale: "en",
        fallbackLocale: false,
        draft: true,
        data: build("English title") as never,
      });
      const publish = payload.update({
        collection,
        id: german.id,
        locale: "en",
        fallbackLocale: false,
        data: { _status: "published" } as never,
      });
      await expect(publish).rejects.toMatchObject({
        data: { errors: [{ message: expect.stringContaining("Complete each draft locale") }] },
      });
    });
  }
});
