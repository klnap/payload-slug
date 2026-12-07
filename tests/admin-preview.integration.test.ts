import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sqliteAdapter } from "@payloadcms/db-sqlite";
import {
  buildConfig,
  type CollectionConfig,
  createClientConfig,
  createLocalReq,
  getPayload,
  type Payload,
} from "payload";

import { readFormFieldValue } from "../src/components/slug-field/read-form-field-value.js";
import { resolvePreviewContext } from "../src/components/slug-field/resolve-preview-context.js";
import { generateSlug, slug, slugField } from "../src/exports/index.js";
import { generateSlugFromValue } from "../src/fields/generate-slug.js";
import type { SlugSchemaField } from "../src/fields/validate-slug-source-localization.js";
import {
  levelNames,
  nestedCollection,
  nestedData,
  nestedSlug,
  nestingMatrix,
} from "./nesting-fixtures.js";

// The Admin preview is exercised without a browser by composing the same pieces the field uses:
// the client config Payload sends to the Admin, its Admin-shaped schema path, its flat dotted
// form-state keys, and then the persisted value from the Local API.

const localeAwareSlugify = ({
  req,
  valueToSlugify,
}: {
  req: { locale?: string | null };
  valueToSlugify: unknown;
}) => generateSlug(String(valueToSlugify ?? ""), { locale: req.locale ?? undefined }) || undefined;

type Case = {
  collection: string;
  label: string;
  /** Document data carrying `title`. */
  data: (title: string) => Record<string, unknown>;
  /** Segments between the collection slug and the Admin's `_index-N` row segment. */
  parents: string[];
  read: (doc: Record<string, unknown>) => string | undefined;
  source: string;
  slugLocalized: boolean;
  expectedLocalized: boolean;
};

const cases: Case[] = [
  {
    collection: "preview-direct",
    label: "direct localization",
    data: (title) => ({ title }),
    parents: [],
    read: (doc) => doc.slug as string | undefined,
    source: "title",
    slugLocalized: true,
    expectedLocalized: true,
  },
  {
    collection: "preview-plain",
    label: "non-localized control",
    data: (title) => ({ title }),
    parents: [],
    read: (doc) => doc.slug as string | undefined,
    source: "title",
    slugLocalized: false,
    expectedLocalized: false,
  },
  ...nestingMatrix.map(([label, levels], index): Case => {
    const names = levelNames(levels);
    return {
      collection: `preview-nested-${index}`,
      label: `inherited localization: ${label}`,
      data: (title) => nestedData(levels, title),
      parents: names,
      read: (doc) => nestedSlug(levels, doc)?.slug,
      source: `${names.join(".")}.title`,
      slugLocalized: false,
      expectedLocalized: true,
    };
  }),
];

const customCases = cases.map((each) => ({ ...each, collection: `custom-${each.collection}` }));

const collections: CollectionConfig[] = [
  {
    slug: "preview-direct",
    fields: [
      { name: "title", type: "text", localized: true },
      slugField({ source: "title", localized: true, modeToggle: true }),
    ],
  },
  {
    slug: "preview-plain",
    fields: [
      { name: "title", type: "text", localized: true },
      slugField({ source: "title", modeToggle: true }),
    ],
  },
  {
    slug: "custom-preview-direct",
    fields: [
      { name: "title", type: "text", localized: true },
      slugField({ source: "title", localized: true, slugify: localeAwareSlugify }),
    ],
  },
  {
    slug: "custom-preview-plain",
    fields: [
      { name: "title", type: "text", localized: true },
      slugField({
        source: "title",
        slugify: ({ valueToSlugify }) => generateSlug(String(valueToSlugify)),
      }),
    ],
  },
  ...nestingMatrix.flatMap(([, levels], index) => [
    nestedCollection(`preview-nested-${index}`, levels),
    nestedCollection(`custom-preview-nested-${index}`, levels, localeAwareSlugify),
  ]),
];

const dir = mkdtempSync(join(tmpdir(), "payload-slug-preview-"));
let payload: Payload;
let clientFields: (collection: string) => SlugSchemaField[];

beforeAll(async () => {
  const config = await buildConfig({
    secret: "test-secret",
    plugins: [slug()],
    db: sqliteAdapter({ client: { url: `file:${join(dir, "db.sqlite")}` }, push: true }),
    typescript: { autoGenerate: false },
    localization: { locales: ["en", "de"], defaultLocale: "en", fallback: true },
    collections,
  });
  payload = await getPayload({ config, key: "admin-preview" });
  const { i18n } = await createLocalReq({}, payload);
  const client = createClientConfig({
    config: payload.config,
    i18n,
    importMap: {},
    user: { id: 1, collection: "users" } as never,
  });
  clientFields = (collection) => {
    const found = client.collections.find((each) => each.slug === collection);
    if (!found) throw new Error(`Missing client config for ${collection}`);
    return found.fields as SlugSchemaField[];
  };
});

afterAll(async () => {
  await payload.destroy();
  rmSync(dir, { recursive: true, force: true });
});

// Titles carry the locale so a non-localized (globally unique) slug never collides across locales.
const titleFor = (locale: string) => `Übung ${locale}`;
const expectedSlug = (locale: string, localized: boolean) =>
  `${locale === "de" && localized ? "uebung" : "ubung"}-${locale}`;

describe("built-in Admin preview equals the persisted slug", () => {
  for (const each of cases) {
    for (const locale of ["de", "en"] as const) {
      it(`${each.label} (${locale})`, async () => {
        const context = resolvePreviewContext({
          entitySlug: each.collection,
          fieldLocalized: false,
          fields: clientFields(each.collection),
          localizationEnabled: true,
          schemaPath: [each.collection, ...each.parents, "_index-1", "slug"].join("."),
          slugLocalized: each.slugLocalized,
          source: each.source,
        });
        expect(context.configurationError).toBeUndefined();
        expect(context.isSlugLocalized).toBe(each.expectedLocalized);

        // Payload keys the Admin form state by full dotted path.
        const formState = { [each.source]: { value: titleFor(locale) } };
        const previewed = generateSlugFromValue(readFormFieldValue(formState, each.source), {
          localized: context.isSlugLocalized,
          locale,
        });
        const saved = await payload.create({
          collection: each.collection as never,
          locale,
          fallbackLocale: false,
          data: each.data(titleFor(locale)) as never,
        });

        expect(previewed).toBe(expectedSlug(locale, each.expectedLocalized));
        expect(each.read(saved as never)).toBe(previewed);
      });
    }
  }

  it("rejects a preview whose slug path does not exist", () => {
    const context = resolvePreviewContext({
      entitySlug: "preview-direct",
      fields: clientFields("preview-direct"),
      localizationEnabled: true,
      schemaPath: "preview-direct._index-1.missing",
      slugLocalized: true,
      source: "title",
    });
    expect(context.configurationError).toContain("does not exist");
  });
});

describe("locale switching keeps each locale isolated", () => {
  const deep = nestingMatrix.findIndex(([label]) => label === "group>tab");
  const levels = nestingMatrix[deep]?.[1] ?? [];
  const collection = `preview-nested-${deep}`;
  const read = (doc: unknown) => nestedSlug(levels, doc as Record<string, unknown>)?.slug;

  it("does not change another locale when one locale is edited", async () => {
    const german = await payload.create({
      collection: collection as never,
      locale: "de",
      draft: true,
      fallbackLocale: false,
      data: nestedData(levels, "Übung Isolation") as never,
    });
    const english = await payload.update({
      collection: collection as never,
      id: german.id,
      locale: "en",
      draft: true,
      fallbackLocale: false,
      data: nestedData(levels, "Übung Isolation") as never,
    });
    expect(read(english)).toBe("ubung-isolation");

    await payload.update({
      collection: collection as never,
      id: german.id,
      locale: "en",
      draft: true,
      fallbackLocale: false,
      data: nestedData(levels, "Changed English title") as never,
    });
    const again = await payload.findByID({
      collection: collection as never,
      id: german.id,
      locale: "de",
      draft: true,
      fallbackLocale: false,
    });
    expect(read(again)).toBe("uebung-isolation");
  });
});

describe("custom slugify through the Admin endpoint equals the persisted slug", () => {
  const endpoint = () => {
    const found = payload.config.endpoints.find((each) => each.path === "/payload-slug/slugify");
    if (!found) throw new Error("slugify endpoint is not registered");
    return found.handler;
  };

  const request = async (body: unknown, user: object | undefined) => {
    const req = await createLocalReq({ user: user as never }, payload);
    const raw = JSON.stringify(body);
    Object.assign(req, {
      body: new Response(raw).body,
      headers: new Headers({ "content-length": String(raw.length) }),
    });
    const response = await endpoint()(req);
    return { status: response.status, body: (await response.json()) as { slug?: string } };
  };

  const editor = { id: 1, collection: "users" };

  for (const each of customCases) {
    for (const locale of ["de", "en"] as const) {
      it(`${each.label} (${locale})`, async () => {
        const previewed = await request(
          {
            collection: each.collection,
            fieldPath: [each.collection, ...each.parents, "_index-1", "slug"].join("."),
            valueToSlugify: titleFor(locale),
            data: {},
            locale,
            "fallback-locale": null,
          },
          editor,
        );
        const saved = await payload.create({
          collection: each.collection as never,
          locale,
          fallbackLocale: false,
          data: each.data(titleFor(locale)) as never,
        });

        expect(previewed.status).toBe(200);
        expect(previewed.body.slug).toBe(expectedSlug(locale, each.expectedLocalized));
        expect(each.read(saved as never)).toBe(previewed.body.slug);
      });
    }
  }

  it("keeps rejecting unauthenticated and malformed requests", async () => {
    const valid = {
      collection: "custom-preview-direct",
      fieldPath: "custom-preview-direct.slug",
      valueToSlugify: "Übung",
      data: {},
      locale: "de",
    };
    expect((await request(valid, undefined)).status).toBe(401);
    expect((await request({ ...valid, collection: "missing" }, editor)).status).toBe(400);
    expect(
      (await request({ ...valid, fieldPath: "custom-preview-direct.title" }, editor)).status,
    ).toBe(400);
  });
});
