import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { postgresAdapter } from "@payloadcms/db-postgres";
import { GRAPHQL_POST } from "@payloadcms/next/routes";
import {
  buildConfig,
  createLocalReq,
  Forbidden,
  getPayload,
  handleEndpoints,
  type Payload,
} from "payload";
import { slug, slugField } from "../src/exports/index.js";
import { handleSlugifyServerFunction } from "../src/server/slugify-endpoint.js";

const databaseURL = process.env.PAYLOAD_TEST_POSTGRES_URL;
const postgresTest = databaseURL ? it : it.skip;
const runID = crypto.randomUUID();
let payload: Payload | undefined;

beforeAll(async () => {
  if (!databaseURL) return;
  const config = await buildConfig({
    secret: "test-secret",
    plugins: [slug()],
    db: postgresAdapter({ pool: { connectionString: databaseURL, max: 4 }, push: true }),
    typescript: { autoGenerate: false },
    localization: { locales: ["en", "fr", "de"], defaultLocale: "en", fallback: true },
    collections: [
      {
        slug: "pages",
        versions: { drafts: true },
        access: {
          create: () => true,
          read: () => true,
          update: () => true,
        },
        fields: [
          { name: "title", type: "text", localized: true },
          { name: "summary", type: "text" },
          slugField({ source: "title", localized: true, modeToggle: true }),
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
        slug: "live-pages",
        fields: [
          { name: "title", type: "text" },
          { name: "summary", type: "text" },
          slugField({ source: "title", modeToggle: true }),
        ],
      },
      {
        slug: "protected-pages",
        access: {
          read: ({ req }) => ({
            tenant: { equals: (req.user as { tenant?: string } | null)?.tenant },
          }),
        },
        fields: [
          { name: "tenant", type: "text" },
          { name: "visible", type: "checkbox" },
          {
            name: "title",
            type: "text",
            access: { read: ({ doc }) => doc?.visible === true },
          },
          slugField({
            source: "title",
            slugify: async ({ valueToSlugify, req }) => `${req.locale}-${String(valueToSlugify)}`,
          }),
        ],
      },
      {
        // The slug is localized only through `outer`, two levels below the locale boundary.
        slug: "inherited-localized",
        versions: { drafts: true },
        fields: [
          {
            name: "outer",
            type: "group",
            localized: true,
            fields: [
              {
                type: "tabs",
                tabs: [
                  {
                    name: "inner",
                    fields: [
                      { name: "title", type: "text" },
                      slugField({ source: "outer.inner.title", modeToggle: true }),
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  });
  payload = await getPayload({ config });
});

afterAll(async () => {
  if (payload) await payload.destroy();
});

describe("Payload PostgreSQL slug integration", () => {
  postgresTest("keeps slugs stable in collections without a draft lifecycle", async () => {
    if (!payload) throw new Error("PAYLOAD_TEST_POSTGRES_URL is required");
    const created = await payload.create({
      collection: "live-pages",
      data: { title: `Stable live title ${runID}`, summary: "Initial" },
    });
    expect(created.slug).toBe(`stable-live-title-${runID}`);

    const updated = await payload.update({
      collection: "live-pages",
      id: created.id,
      data: { title: `Changed live title ${runID}`, summary: "Unrelated update" },
    });
    expect(updated.title).toBe(`Changed live title ${runID}`);
    expect(updated.slug).toBe(`stable-live-title-${runID}`);

    const explicitlyChanged = await payload.update({
      collection: "live-pages",
      id: created.id,
      data: { slugMode: "manual", slug: `explicit-live-${runID}` },
    });
    expect(explicitlyChanged.slug).toBe(`explicit-live-${runID}`);
  });

  postgresTest(
    "enforces locale-scoped uniqueness under concurrent writes and preserves drafts",
    async () => {
      if (!payload) throw new Error("PAYLOAD_TEST_POSTGRES_URL is required");

      const english = await payload.create({
        collection: "pages",
        locale: "en",
        data: { _status: "published", title: `Shared title ${runID}`, summary: "Before" },
      });
      const french = await payload.create({
        collection: "pages",
        locale: "fr",
        fallbackLocale: false,
        data: { _status: "published", title: `Shared title ${runID}` },
      });
      expect(english.slug).toBe(`shared-title-${runID}`);
      expect(french.slug).toBe(`shared-title-${runID}`);
      expect(french.id).not.toBe(english.id);

      await expect(
        payload.create({
          collection: "pages",
          locale: "en",
          data: { _status: "published", title: `Shared title ${runID}` },
        }),
      ).rejects.toThrow();
      const afterDuplicate = await payload.find({
        collection: "pages",
        where: { slug: { equals: `shared-title-${runID}` } },
        locale: "en",
        fallbackLocale: false,
        overrideAccess: true,
      });
      expect(afterDuplicate.totalDocs).toBe(1);

      const racingWrites = await Promise.allSettled([
        payload.create({
          collection: "pages",
          locale: "en",
          data: { _status: "published", title: `Concurrent title ${runID}` },
        }),
        payload.create({
          collection: "pages",
          locale: "en",
          data: { _status: "published", title: `Concurrent title ${runID}` },
        }),
      ]);
      expect(racingWrites.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
      expect(racingWrites.filter(({ status }) => status === "rejected")).toHaveLength(1);

      const manualWrites = await Promise.allSettled([
        payload.create({
          collection: "pages",
          locale: "en",
          data: {
            _status: "published",
            title: `Manual A ${runID}`,
            slugMode: "manual",
            slug: `manual-${runID}`,
          },
        }),
        payload.create({
          collection: "pages",
          locale: "en",
          data: {
            _status: "published",
            title: `Manual B ${runID}`,
            slugMode: "manual",
            slug: `manual-${runID}`,
          },
        }),
      ]);
      expect(manualWrites.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
      expect(manualWrites.filter(({ status }) => status === "rejected")).toHaveLength(1);

      const updated = await payload.update({
        collection: "pages",
        id: english.id,
        locale: "en",
        data: { title: "Changed title", summary: "After" },
      });
      expect(updated.slug).toBe(`shared-title-${runID}`);

      const frenchAfterEnglishUpdate = await payload.findByID({
        collection: "pages",
        id: english.id,
        locale: "fr",
        fallbackLocale: false,
      });
      expect(frenchAfterEnglishUpdate.slug).toBeUndefined();

      const draft = await payload.create({
        collection: "pages",
        locale: "en",
        draft: true,
        data: { title: `Draft title ${runID}` },
      });
      expect(draft._status).toBe("draft");
      const published = await payload.update({
        collection: "pages",
        id: draft.id,
        locale: "en",
        data: { _status: "published" },
      });
      expect(published._status).toBe("published");
      expect(published.slug).toBe(`draft-title-${runID}`);

      const localizedDraft = await payload.create({
        collection: "pages",
        locale: "en",
        draft: true,
        data: {},
      });
      const localizedFrench = await payload.update({
        collection: "pages",
        id: localizedDraft.id,
        locale: "fr",
        fallbackLocale: false,
        draft: true,
        data: { title: `French title ${runID}` },
      });
      expect(localizedFrench.slug).toBe(`french-title-${runID}`);
      await expect(
        payload.update({
          collection: "pages",
          id: localizedDraft.id,
          locale: "fr",
          data: { _status: "published" },
        }),
      ).rejects.toThrow();
      await payload.update({
        collection: "pages",
        id: localizedDraft.id,
        locale: "en",
        fallbackLocale: false,
        draft: true,
        data: { title: `English title ${runID}` },
      });
      const publishedLocalized = await payload.update({
        collection: "pages",
        id: localizedDraft.id,
        locale: "en",
        data: { _status: "published" },
      });
      expect(publishedLocalized.slug).toBe(`english-title-${runID}`);
      const frenchPublished = await payload.findByID({
        collection: "pages",
        id: localizedDraft.id,
        locale: "fr",
        fallbackLocale: false,
      });
      expect(frenchPublished.slug).toBe(`french-title-${runID}`);

      const nested = await payload.create({
        collection: "nested-pages",
        locale: "en",
        draft: true,
        data: { hero: { title: `Nested PG title ${runID}` }, seo: { slugMode: "auto" } },
      });
      expect(nested.seo.slug).toBe(`nested-pg-title-${runID}`);

      const indexes = await payload.db.pool.query<{ indexdef: string }>(
        "SELECT indexdef FROM pg_indexes WHERE schemaname = current_schema() AND tablename LIKE 'pages%locales%'",
      );
      const localizedSlugIndex = indexes.rows.find(({ indexdef }) =>
        /UNIQUE.*\(.*slug.*_locale.*\)/i.test(indexdef),
      );
      expect(localizedSlugIndex).toBeDefined();
    },
  );

  postgresTest("keeps duplicate and competing publication conflicts atomic", async () => {
    if (!payload) throw new Error("PAYLOAD_TEST_POSTGRES_URL is required");
    const payloadInstance = payload;

    const original = await payloadInstance.create({
      collection: "pages",
      locale: "en",
      data: { _status: "published", title: `Duplicate source ${runID}` },
    });
    await expect(
      payloadInstance.duplicate({
        collection: "pages",
        id: original.id,
        locale: "en",
        draft: false,
      }),
    ).rejects.toThrow();
    const originalAfterDuplicate = await payloadInstance.findByID({
      collection: "pages",
      id: original.id,
      locale: "en",
      overrideAccess: true,
    });
    expect(originalAfterDuplicate.slug).toBe(`duplicate-source-${runID}`);

    const drafts = await Promise.all([
      payloadInstance.create({
        collection: "pages",
        locale: "en",
        draft: true,
        data: { title: `Competing draft A ${runID}` },
      }),
      payloadInstance.create({
        collection: "pages",
        locale: "en",
        draft: true,
        data: { title: `Competing draft B ${runID}` },
      }),
    ]);
    const publications = await Promise.allSettled(
      drafts.map(({ id }) =>
        payloadInstance.update({
          collection: "pages",
          id,
          locale: "en",
          data: {
            _status: "published",
            slugMode: "manual",
            slug: `competing-publication-${runID}`,
          },
        }),
      ),
    );
    expect(publications.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
    expect(publications.filter(({ status }) => status === "rejected")).toHaveLength(1);

    const competing = await Promise.all(
      drafts.map(({ id }) =>
        payloadInstance.findByID({
          collection: "pages",
          id,
          locale: "en",
          draft: true,
          overrideAccess: true,
        }),
      ),
    );
    expect(competing.filter(({ _status }) => _status === "published")).toHaveLength(1);
    expect(competing.filter(({ _status }) => _status === "draft")).toHaveLength(1);
    expect(competing.find(({ _status }) => _status === "published")?.slug).toBe(
      `competing-publication-${runID}`,
    );
  });

  postgresTest(
    "preserves established slugs when restoring historical PostgreSQL versions",
    async () => {
      if (!payload) throw new Error("PAYLOAD_TEST_POSTGRES_URL is required");
      const original = await payload.create({
        collection: "pages",
        locale: "en",
        data: { _status: "published", title: `Historical source ${runID}`, summary: "before" },
      });
      await payload.update({
        collection: "pages",
        id: original.id,
        locale: "en",
        data: { title: `Changed source ${runID}`, summary: "after" },
      });
      const versions = await payload.findVersions({
        collection: "pages",
        where: { parent: { equals: original.id } },
        overrideAccess: true,
      });
      const initial = versions.docs.find(
        ({ version }) => version.title === `Historical source ${runID}`,
      );
      expect(initial).toBeDefined();
      if (!initial) throw new Error("Expected the initial PostgreSQL version to exist");
      const restored = await payload.restoreVersion({
        collection: "pages",
        id: initial.id,
        overrideAccess: true,
      });
      expect(restored.title).toBe(`Historical source ${runID}`);
      expect(restored.slug).toBe(`historical-source-${runID}`);
      expect(restored._status).toBe("published");
    },
  );

  postgresTest(
    "applies slug lifecycle through Payload REST, GraphQL, and REST bulk updates",
    async () => {
      if (!payload) throw new Error("PAYLOAD_TEST_POSTGRES_URL is required");
      const payloadInstance = payload;
      const request = async (path: string, method: string, body?: unknown) =>
        handleEndpoints({
          config: payloadInstance.config,
          request: new Request(`http://payload.local/api/${path}`, {
            method,
            headers: body === undefined ? undefined : { "Content-Type": "application/json" },
            body: body === undefined ? undefined : JSON.stringify(body),
          }),
        });

      const createRest = async (title: string) => {
        const response = await request("pages?locale=en", "POST", {
          title,
          _status: "published",
        });
        const responseBody = await response.text();
        if (response.status !== 201) {
          throw new Error(`REST create failed (${response.status}): ${responseBody}`);
        }
        return JSON.parse(responseBody) as {
          doc: { id: string | number; slug: string };
        };
      };
      const restA = await createRest(`REST page A ${runID}`);
      const restB = await createRest(`REST page B ${runID}`);
      expect(restA.doc.slug).toBe(`rest-page-a-${runID}`);
      expect(restB.doc.slug).toBe(`rest-page-b-${runID}`);

      const updateURL = new URL(`http://payload.local/api/pages/${restA.doc.id}`);
      updateURL.searchParams.set("locale", "en");
      const partialUpdate = await handleEndpoints({
        config: payloadInstance.config,
        request: new Request(updateURL, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ summary: "REST partial update" }),
        }),
      });
      expect(partialUpdate.status).toBe(200);
      expect(((await partialUpdate.json()) as { doc: { slug: string } }).doc.slug).toBe(
        restA.doc.slug,
      );

      const bulkURL = new URL("http://payload.local/api/pages");
      bulkURL.searchParams.set("where[id][in][0]", String(restA.doc.id));
      bulkURL.searchParams.set("where[id][in][1]", String(restB.doc.id));
      bulkURL.searchParams.set("locale", "en");
      const bulkUpdate = await handleEndpoints({
        config: payloadInstance.config,
        request: new Request(bulkURL, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ summary: "REST bulk update" }),
        }),
      });
      expect(bulkUpdate.status).toBe(200);
      const bulkBody = (await bulkUpdate.json()) as {
        docs: { id: string | number; slug: string }[];
      };
      expect(bulkBody.docs).toHaveLength(2);
      expect(bulkBody.docs.map(({ slug }) => slug).sort()).toEqual(
        [restA.doc.slug, restB.doc.slug].sort(),
      );

      const graphQLResponse = await GRAPHQL_POST(payloadInstance.config)(
        new Request("http://payload.local/api/graphql", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            query: `mutation { createPage(data: { title: "GraphQL page ${runID}", _status: published }) { id slug } }`,
          }),
        }),
      );
      expect(graphQLResponse.status).toBe(200);
      const graphQLBody = (await graphQLResponse.json()) as {
        errors?: { message: string }[];
        data?: { createPage?: { slug: string } };
      };
      expect(graphQLBody.errors).toBeUndefined();
      expect(graphQLBody.data?.createPage?.slug).toBe(`graphql-page-${runID}`);
    },
  );

  postgresTest(
    "enforces conditional collection and source-field read access in the preview path",
    async () => {
      if (!payload) throw new Error("PAYLOAD_TEST_POSTGRES_URL is required");
      const visible = await payload.create({
        collection: "protected-pages",
        overrideAccess: true,
        data: { tenant: "blue", visible: true, title: `Visible source ${runID}` },
      });
      const hidden = await payload.create({
        collection: "protected-pages",
        overrideAccess: true,
        data: { tenant: "blue", visible: false, title: `Private source ${runID}` },
      });
      const blueReq = await createLocalReq(
        { user: { id: "blue-user", tenant: "blue" } as never, locale: "fr" },
        payload,
      );
      const previewArgs = {
        collection: "protected-pages",
        fieldPath: "slug",
        valueToSlugify: `Visible source ${runID}`,
        data: { title: `Visible source ${runID}` },
      };

      await expect(
        handleSlugifyServerFunction(payload.config, { ...previewArgs, id: visible.id }, blueReq),
      ).resolves.toBe(`fr-Visible source ${runID}`);
      const enReq = await createLocalReq(
        { user: { id: "blue-user", tenant: "blue" } as never, locale: "en" },
        payload,
      );
      await expect(
        handleSlugifyServerFunction(payload.config, { ...previewArgs, id: visible.id }, enReq),
      ).resolves.toBe(visible.slug);
      await expect(
        handleSlugifyServerFunction(payload.config, { ...previewArgs, id: hidden.id }, blueReq),
      ).rejects.toBeInstanceOf(Forbidden);

      const redReq = await createLocalReq(
        { user: { id: "red-user", tenant: "red" } as never, locale: "fr" },
        payload,
      );
      await expect(
        handleSlugifyServerFunction(payload.config, { ...previewArgs, id: visible.id }, redReq),
      ).rejects.toBeInstanceOf(Forbidden);
      await expect(
        handleSlugifyServerFunction(payload.config, previewArgs, blueReq),
      ).rejects.toBeInstanceOf(Forbidden);
    },
  );

  describe("inherited localization", () => {
    const content = (title?: string, extra: Record<string, unknown> = {}) => ({
      outer: { inner: { title, ...extra } },
    });
    const slugOf = (doc: unknown) =>
      (doc as { outer?: { inner?: { slug?: string } } }).outer?.inner?.slug;
    const mustPayload = () => {
      if (!payload) throw new Error("PAYLOAD_TEST_POSTGRES_URL is required");
      return payload;
    };

    postgresTest("applies German slug rules only to the localized value", async () => {
      const db = mustPayload();
      const german = await db.create({
        collection: "inherited-localized" as never,
        locale: "de",
        fallbackLocale: false,
        data: content(`Übung ${runID}`) as never,
      });
      expect(slugOf(german)).toBe(`uebung-${runID}`);
      const english = await db.update({
        collection: "inherited-localized" as never,
        id: german.id,
        locale: "en",
        fallbackLocale: false,
        data: content(`Übung ${runID}`) as never,
      });
      expect(slugOf(english)).toBe(`ubung-${runID}`);
    });

    postgresTest("blocks publishing while another locale holds a placeholder", async () => {
      const db = mustPayload();
      const draft = await db.create({
        collection: "inherited-localized" as never,
        locale: "de",
        draft: true,
        data: content() as never,
      });
      await db.update({
        collection: "inherited-localized" as never,
        id: draft.id,
        locale: "en",
        fallbackLocale: false,
        draft: true,
        data: content(`Guard ${runID}`) as never,
      });
      const publish = () =>
        db.update({
          collection: "inherited-localized" as never,
          id: draft.id,
          locale: "en",
          fallbackLocale: false,
          data: { _status: "published" } as never,
        });
      await expect(publish()).rejects.toMatchObject({
        data: { errors: [{ message: expect.stringContaining("Complete each draft locale") }] },
      });
      await db.update({
        collection: "inherited-localized" as never,
        id: draft.id,
        locale: "de",
        fallbackLocale: false,
        draft: true,
        data: content(`Wächter ${runID}`) as never,
      });
      expect(slugOf(await publish())).toBe(`guard-${runID}`);
    });

    postgresTest("still reserves placeholders written before inherited localization", async () => {
      const db = mustPayload();
      const draft = await db.create({
        collection: "inherited-localized" as never,
        locale: "en",
        draft: true,
        data: content() as never,
      });
      const req = await createLocalReq({ locale: "en" }, db);
      const versions = await db.db.findVersions({
        collection: "inherited-localized" as never,
        limit: 1,
        locale: "en",
        req,
        sort: "-updatedAt",
        where: { parent: { equals: draft.id } },
      });
      const latest = JSON.parse(JSON.stringify(versions.docs[0]));
      await db.db.updateVersion({
        collection: "inherited-localized" as never,
        id: latest.id,
        locale: "en",
        req,
        versionData: {
          ...latest,
          version: {
            ...latest.version,
            outer: {
              en: {
                ...latest.version.outer,
                inner: {
                  ...latest.version.outer.inner,
                  slug: `__payload-slug-draft__-${crypto.randomUUID()}`,
                },
              },
            },
          },
        } as never,
      });
      await expect(
        db.update({
          collection: "inherited-localized" as never,
          id: draft.id,
          locale: "en",
          fallbackLocale: false,
          data: { ...content(undefined, { slugMode: "manual" }), _status: "published" } as never,
        }),
      ).rejects.toMatchObject({
        data: { errors: [{ message: expect.stringContaining("temporary draft slug") }] },
      });
    });
  });
});
