import { describe, expect, it } from "bun:test";
import { sqliteAdapter } from "@payloadcms/db-sqlite";
import { buildConfig, type CollectionConfig, type GlobalConfig, type Payload } from "payload";
import { slug, slugField } from "../../src/exports/index.js";

const configWith = async ({
  collections,
  globals,
  localization,
}: {
  collections: CollectionConfig[];
  globals?: GlobalConfig[];
  localization?: { locales: string[]; defaultLocale: string };
}) =>
  buildConfig({
    secret: "localization-contract-test",
    db: sqliteAdapter({ client: { url: ":memory:" }, push: true }),
    typescript: { autoGenerate: false },
    plugins: [slug()],
    collections,
    globals,
    localization,
  });

const validateAtStartup = async (config: Awaited<ReturnType<typeof configWith>>) => {
  await config.onInit?.({ config } as Payload);
};

describe("slug plugin localization configuration", () => {
  const localization = { locales: ["en", "fr"], defaultLocale: "en" };

  it("validates sanitized nested collection and global schemas", async () => {
    const config = await configWith({
      localization,
      collections: [
        {
          slug: "pages",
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
      ],
      globals: [
        {
          slug: "settings",
          fields: [
            {
              type: "tabs",
              tabs: [
                {
                  name: "content",
                  localized: true,
                  fields: [{ name: "title", type: "text" }],
                },
              ],
            },
            slugField({ source: "content.title", localized: true }),
          ],
        },
      ],
    });

    await expect(validateAtStartup(config)).resolves.toBeUndefined();
  });

  it("rejects a localized slug when Payload localization is missing", async () => {
    const config = await configWith({
      collections: [
        {
          slug: "pages",
          fields: [
            { name: "title", type: "text", localized: true },
            slugField({ source: "title", localized: true }),
          ],
        },
      ],
    });

    await expect(validateAtStartup(config)).rejects.toThrow(
      "A localized slug requires Payload localization to be configured",
    );

    const inherited = await configWith({
      collections: [
        {
          slug: "pages",
          fields: [
            {
              name: "content",
              type: "group",
              localized: true,
              fields: [{ name: "title", type: "text" }, slugField({ source: "content.title" })],
            },
          ],
        },
      ],
    });
    await expect(validateAtStartup(inherited)).rejects.toThrow(
      "A localized slug requires Payload localization to be configured",
    );
  });

  it("rejects non-localized or missing source fields after Payload sanitization", async () => {
    const notLocalized = await configWith({
      localization,
      collections: [
        {
          slug: "pages",
          fields: [
            { name: "title", type: "text" },
            slugField({ source: "title", localized: true }),
          ],
        },
      ],
    });
    await expect(validateAtStartup(notLocalized)).rejects.toThrow(
      "must be localized directly or through a parent field",
    );

    const missing = await configWith({
      localization,
      collections: [
        {
          slug: "pages",
          fields: [slugField({ source: "missing", localized: true })],
        },
      ],
    });
    await expect(validateAtStartup(missing)).rejects.toThrow(
      'Slug source "missing" does not match a field in this schema',
    );

    const invalidGlobal = await configWith({
      localization,
      collections: [],
      globals: [
        {
          slug: "settings",
          fields: [
            { name: "title", type: "text" },
            slugField({ source: "title", localized: true }),
          ],
        },
      ],
    });
    await expect(validateAtStartup(invalidGlobal)).rejects.toThrow(
      "must be localized directly or through a parent field",
    );
  });
});
