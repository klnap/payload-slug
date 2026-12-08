import { describe, expect, it } from "bun:test";
import { type Field, ValidationError } from "payload";
import { slugField } from "../../src/fields/slug-field.js";
import {
  getConfiguredSlugFields,
  isSlugEffectivelyLocalized,
  type SlugSchemaField,
  validateSlugSourceLocalization,
} from "../../src/fields/validate-slug-source-localization.js";

const text = (name: string, localized = false): SlugSchemaField => ({
  name,
  type: "text",
  localized,
});

const slug = (localized = false): SlugSchemaField => ({
  name: "slug",
  type: "text",
  localized,
  custom: { isPayloadSlugField: true, source: "title", slugLocalized: localized },
});

const validate = ({
  fields,
  slugLocalized = true,
  slugPath = "slug",
  source = "title",
  localizationEnabled = true,
}: {
  fields: SlugSchemaField[];
  slugLocalized?: boolean;
  slugPath?: string;
  source?: string;
  localizationEnabled?: boolean;
}) =>
  validateSlugSourceLocalization({
    fields,
    localizationEnabled,
    slugLocalized,
    slugPath,
    source,
  });

describe("localized slug source contract", () => {
  it("accepts a directly localized source field", () => {
    expect(validate({ fields: [text("title", true), slug(true)] })).toBeUndefined();
    expect(
      validate({ fields: [text("title", true), slug(true)], slugPath: "_index-2.slug" }),
    ).toBeUndefined();
  });

  it("accepts a source and slug localized by a named parent group", () => {
    const fields: SlugSchemaField[] = [
      {
        name: "content",
        type: "group",
        localized: true,
        fields: [
          text("title"),
          {
            ...slug(false),
            name: "slug",
            custom: { isPayloadSlugField: true, source: "content.title" },
          },
        ],
      },
    ];

    expect(
      validate({ fields, slugLocalized: false, slugPath: "content.slug", source: "content.title" }),
    ).toBeUndefined();
    expect(getConfiguredSlugFields(fields)[0]?.effectivelyLocalized).toBe(true);
  });

  it("accepts source localization inherited from a named localized tab", () => {
    const fields: SlugSchemaField[] = [
      {
        type: "tabs",
        tabs: [{ name: "content", localized: true, fields: [text("title")] }],
      },
      slug(true),
    ];

    expect(validate({ fields, source: "content.title" })).toBeUndefined();
  });

  it("resolves effective slug localization through groups and named tabs only", () => {
    const inherited = (container: SlugSchemaField): SlugSchemaField[] => [container];
    const notLocalized: SlugSchemaField = { ...slug(false), custom: { isPayloadSlugField: true } };
    const group = (localized: boolean) =>
      inherited({ name: "c", type: "group", localized, fields: [notLocalized] });
    const tab = (localized: boolean) =>
      inherited({ type: "tabs", tabs: [{ name: "c", localized, fields: [notLocalized] }] });

    expect(isSlugEffectivelyLocalized(group(true), "c.slug", false)).toBe(true);
    expect(isSlugEffectivelyLocalized(tab(true), "c.slug", false)).toBe(true);
    expect(isSlugEffectivelyLocalized(group(false), "c.slug", false)).toBe(false);
    expect(isSlugEffectivelyLocalized(tab(false), "c.slug", false)).toBe(false);
    expect(isSlugEffectivelyLocalized([notLocalized], "slug", false)).toBe(false);
    expect(isSlugEffectivelyLocalized([notLocalized], "slug", true)).toBe(true);
    expect(isSlugEffectivelyLocalized(group(false), "missing.slug", false)).toBe(false);
  });

  it("rejects a localized slug whose source is not effectively localized", () => {
    expect(validate({ fields: [text("title"), slug(true)] })).toContain(
      "must be localized directly or through a parent field",
    );
  });

  it("rejects missing sources and missing localization configuration", () => {
    expect(validate({ fields: [slug(true)], source: "missing" })).toContain(
      "does not match a field",
    );
    expect(
      validate({ fields: [text("title", true), slug(true)], localizationEnabled: false }),
    ).toContain("Payload localization is not configured");
  });

  it("rejects nested traversal through arrays and blocks", () => {
    const fields: SlugSchemaField[] = [
      {
        name: "sections",
        type: "array",
        localized: true,
        fields: [text("title", true)],
      },
      slug(true),
    ];

    expect(validate({ fields, source: "sections.title" })).toContain(
      "cannot traverse an array or blocks field",
    );
  });

  it("enforces the contract before standalone slugField persistence", async () => {
    const slugConfig = slugField({ source: "title", localized: true });
    const hooks = (
      slugConfig as unknown as {
        hooks?: { beforeChange?: ((args: never) => Promise<unknown>)[] };
      }
    ).hooks;
    const hook = hooks?.beforeChange?.[0];
    expect(hook).toBeDefined();

    const result = hook?.({
      value: undefined,
      data: { title: "Hello" },
      operation: "create",
      schemaPath: ["slug"],
      path: ["slug"],
      field: slugConfig,
      collection: { fields: [text("title"), slugConfig] },
      global: null,
      req: { payload: { config: { localization: { locales: ["en"] } } } },
    } as never);
    await expect(result).rejects.toBeInstanceOf(ValidationError);
  });

  it("allows standalone generation from a source inherited from a localized group", async () => {
    const nestedSlug = slugField({ source: "content.title" });
    const hooks = (
      nestedSlug as unknown as {
        hooks?: { beforeChange?: ((args: never) => Promise<unknown>)[] };
      }
    ).hooks;
    const hook = hooks?.beforeChange?.[0];
    const content: SlugSchemaField = {
      name: "content",
      type: "group",
      localized: true,
      fields: [text("title"), nestedSlug as unknown as SlugSchemaField],
    };

    await expect(
      hook?.({
        value: undefined,
        data: { content: { title: "Bonjour" } },
        operation: "create",
        schemaPath: ["content", "slug"],
        path: ["content", "slug"],
        field: nestedSlug as Field,
        collection: { fields: [content] },
        global: null,
        req: { payload: { config: { localization: { locales: ["en", "fr"] } } } },
      } as never),
    ).resolves.toBe("bonjour");
  });

  it("rejects standalone saves when an inherited localized slug has no Payload localization", async () => {
    const nestedSlug = slugField({ source: "content.title" });
    const hooks = (
      nestedSlug as unknown as {
        hooks?: { beforeChange?: ((args: never) => Promise<unknown>)[] };
      }
    ).hooks;
    const hook = hooks?.beforeChange?.[0];
    const content: SlugSchemaField = {
      name: "content",
      type: "group",
      localized: true,
      fields: [text("title"), nestedSlug as unknown as SlugSchemaField],
    };

    const result = hook?.({
      value: undefined,
      data: { content: { title: "Bonjour" } },
      operation: "create",
      schemaPath: ["content", "slug"],
      path: ["content", "slug"],
      field: nestedSlug as Field,
      collection: { fields: [content] },
      global: null,
      req: { payload: { config: {} } },
    } as never);

    await expect(result).rejects.toBeInstanceOf(ValidationError);
  });

  it("enforces the source contract for standalone Global fields", async () => {
    const slugConfig = slugField({ source: "title", localized: true });
    const hook = (
      slugConfig as unknown as {
        hooks?: { beforeChange?: ((args: never) => Promise<unknown>)[] };
      }
    ).hooks?.beforeChange?.[0];

    const result = hook?.({
      value: undefined,
      data: { title: "Settings" },
      operation: "create",
      schemaPath: ["slug"],
      path: ["slug"],
      field: slugConfig,
      collection: null,
      global: { fields: [text("title"), slugConfig] },
      req: { payload: { config: { localization: { locales: ["en"] } } } },
    } as never);

    await expect(result).rejects.toBeInstanceOf(ValidationError);
  });
});
