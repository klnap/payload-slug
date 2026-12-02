import { describe, expect, it } from "bun:test";
import { type Field, ValidationError } from "payload";
import { slugField } from "../../src/fields/slug-field.js";
import { collectFields } from "../field-tree.js";

type BeforeChangeHook = (args: {
  value: unknown;
  data?: Record<string, unknown>;
  originalDoc?: Record<string, unknown>;
  siblingData?: Record<string, unknown>;
  previousSiblingDoc?: Record<string, unknown>;
  previousValue?: unknown;
  path?: (string | number)[];
  schemaPath?: string[];
  field?: Field;
  collection?: { fields: Field[] };
  global?: null;
  operation: "create" | "update";
  req: Record<string, unknown>;
}) => Promise<unknown>;

const getSlugBeforeChange = (args: Parameters<typeof slugField>[0]): BeforeChangeHook => {
  const row = slugField({ modeToggle: true, ...args });
  const slug = collectFields(row).find((f) => "name" in f && f.name === "slug") as Field & {
    hooks?: { beforeChange?: BeforeChangeHook[] };
  };
  const hook = slug.hooks?.beforeChange?.[0];
  if (!hook) {
    throw new Error("missing beforeChange");
  }
  const localized = args.localized === true;
  const segments = args.source.split(".");
  const sourceName = segments.at(-1) ?? args.source;
  let sourceField: Field = { name: sourceName, type: "text", localized };
  for (const segment of segments.slice(0, -1).reverse()) {
    sourceField = {
      name: segment,
      type: "group",
      localized,
      fields: [sourceField],
    };
  }

  return ((hookArgs) =>
    hook({
      ...hookArgs,
      schemaPath: ["slug"],
      field: slug,
      collection: { fields: [sourceField, slug] },
      global: null,
      req: {
        ...(hookArgs.req ?? {}),
        payload: { config: { localization: { locales: ["en", "fr"] } } },
      },
    } as never)) as BeforeChangeHook;
};

const req = {
  t: (key: string) => key,
};

describe("slug.beforeChange", () => {
  it("returns value unchanged in manual mode", async () => {
    const beforeChange = getSlugBeforeChange({ source: "title" });
    const result = await beforeChange({
      value: "my-custom-slug",
      operation: "update",
      siblingData: { slugMode: "manual" },
      data: { title: "New Title" },
      req,
    });
    expect(result).toBe("my-custom-slug");
  });

  it("slugifies a manual value", async () => {
    const beforeChange = getSlugBeforeChange({ source: "title" });
    const result = await beforeChange({
      value: "Hello World",
      operation: "update",
      siblingData: { slugMode: "manual" },
      data: { title: "New Title" },
      req,
    });
    expect(result).toBe("hello-world");
  });

  it("rejects a manual value that slugifies to empty instead of storing it raw", async () => {
    const beforeChange = getSlugBeforeChange({ source: "title" });
    await expect(
      beforeChange({
        value: "../..",
        operation: "update",
        siblingData: { slugMode: "manual" },
        data: { title: "New Title" },
        req,
      }),
    ).rejects.toThrow(ValidationError);
  });

  it("generates slug from source on create", async () => {
    const beforeChange = getSlugBeforeChange({ source: "title" });
    const result = await beforeChange({
      value: "",
      operation: "create",
      siblingData: { slugMode: "auto" },
      data: { title: "Hello World" },
      req,
    });
    expect(result).toBe("hello-world");
  });

  it("uses a draft placeholder on draft create when auto slug cannot be generated yet", async () => {
    const beforeChange = getSlugBeforeChange({ source: "title" });
    const result = await beforeChange({
      value: "",
      operation: "create",
      siblingData: { slugMode: "auto" },
      data: { title: "", _status: "draft" },
      req,
    });
    expect(result).toMatch(/^__payload-slug-draft__-/);
  });

  it("keeps a submitted slug on create when auto source is unavailable", async () => {
    const beforeChange = getSlugBeforeChange({ source: "title" });
    const result = await beforeChange({
      value: "submitted-slug",
      operation: "create",
      siblingData: { slugMode: "auto" },
      data: { title: "" },
      req,
    });
    expect(result).toBe("submitted-slug");
  });

  it("preserves slug on update when source cannot be resolved", async () => {
    const beforeChange = getSlugBeforeChange({ source: "title" });
    const result = await beforeChange({
      value: "existing-slug",
      operation: "update",
      siblingData: { slugMode: "auto" },
      data: {},
      originalDoc: { slug: "existing-slug", title: "" },
      req,
    });
    expect(result).toBe("existing-slug");
  });

  it("uses custom slugify when configured", async () => {
    const beforeChange = getSlugBeforeChange({
      source: "title",
      slugify: ({ valueToSlugify }) => `x-${String(valueToSlugify)}`,
    });
    const result = await beforeChange({
      value: "",
      operation: "create",
      siblingData: { slugMode: "auto" },
      data: { title: "Hi" },
      req,
    });
    expect(result).toBe("x-Hi");
  });

  it("resolves nested source from document root", async () => {
    const beforeChange = getSlugBeforeChange({ source: "meta.title" });
    const result = await beforeChange({
      value: "",
      operation: "create",
      siblingData: { slugMode: "auto" },
      data: { meta: { title: "Nested" } },
      req,
    });
    expect(result).toBe("nested");
  });

  it("preserves a nested slug from the field hook context when the source is missing", async () => {
    const beforeChange = getSlugBeforeChange({ source: "hero.title" });
    const result = await beforeChange({
      value: "stored-nested-slug",
      previousValue: "stored-nested-slug",
      path: ["seo", "slug"],
      operation: "update",
      siblingData: { slugMode: "auto" },
      data: {},
      req,
    });
    expect(result).toBe("stored-nested-slug");
  });

  it("normalizes a newly submitted Auto slug when its source is missing", async () => {
    const beforeChange = getSlugBeforeChange({ source: "title" });
    const result = await beforeChange({
      value: "Hello World!",
      operation: "create",
      siblingData: { slugMode: "auto" },
      data: {},
      req,
    });
    expect(result).toBe("hello-world");
  });

  it("rejects publishing an internal Auto placeholder without a source", async () => {
    const beforeChange = getSlugBeforeChange({ source: "title" });
    const placeholder = "__payload-slug-draft__-123e4567-e89b-42d3-a456-426614174000";
    await expect(
      beforeChange({
        value: placeholder,
        previousValue: placeholder,
        operation: "update",
        siblingData: { slugMode: "auto" },
        previousSiblingDoc: { slugMode: "auto" },
        originalDoc: { slug: placeholder, _status: "draft" },
        data: { _status: "published" },
        req,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("does not rewrite a historical published placeholder on an unrelated update", async () => {
    const beforeChange = getSlugBeforeChange({ source: "title" });
    const placeholder = "draft-123e4567-e89b-42d3-a456-426614174000";
    const result = await beforeChange({
      value: placeholder,
      previousValue: placeholder,
      operation: "update",
      siblingData: { slugMode: "auto" },
      previousSiblingDoc: { slugMode: "auto" },
      originalDoc: { slug: placeholder, title: "Published title", _status: "published" },
      data: { summary: "Changed" },
      req,
    });
    expect(result).toBe(placeholder);
  });

  it("preserves a manually chosen draft-prefixed slug on publication", async () => {
    const beforeChange = getSlugBeforeChange({ source: "title" });
    const result = await beforeChange({
      value: "draft-my-custom-url",
      previousValue: "draft-my-custom-url",
      operation: "update",
      siblingData: { slugMode: "manual" },
      previousSiblingDoc: { slugMode: "manual" },
      originalDoc: { slug: "draft-my-custom-url", _status: "draft" },
      data: { _status: "published" },
      req,
    });
    expect(result).toBe("draft-my-custom-url");
  });
});

describe("slug.beforeChange without modeToggle", () => {
  const plain = () => getSlugBeforeChange({ source: "title", modeToggle: false });

  it("fills an empty slug from the source", async () => {
    const result = await plain()({
      value: "",
      operation: "create",
      data: { title: "Hello World" },
      req,
    });
    expect(result).toBe("hello-world");
  });

  it("keeps and normalizes a submitted slug when the source changes", async () => {
    const result = await plain()({
      value: "My Slug",
      operation: "update",
      data: { title: "Other" },
      originalDoc: { title: "Hello", slug: "my-slug" },
      req,
    });
    expect(result).toBe("my-slug");
  });

  it("keeps the stored slug when the update does not include one", async () => {
    const result = await plain()({
      value: undefined,
      operation: "update",
      data: { title: "Other" },
      originalDoc: { title: "Hello", slug: "stored" },
      req,
    });
    expect(result).toBe("stored");
  });

  it("regenerates when the editor clears the slug", async () => {
    const result = await plain()({
      value: "",
      operation: "update",
      data: { title: "Fresh Title" },
      originalDoc: { title: "Hello", slug: "stored" },
      req,
    });
    expect(result).toBe("fresh-title");
  });

  it("rejects a slug that normalizes to empty", async () => {
    await expect(
      plain()({ value: "!!!", operation: "create", data: { title: "x" }, req }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("uses a draft placeholder on draft create without a source", async () => {
    const result = await plain()({
      value: undefined,
      operation: "create",
      data: { _status: "draft" },
      req,
    });
    expect(String(result)).toMatch(/^__payload-slug-draft__-/);
  });

  it("rejects a non-draft create without a usable slug source", async () => {
    await expect(
      plain()({ value: undefined, operation: "create", data: {}, req }),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});
