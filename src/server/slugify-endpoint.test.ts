import { describe, expect, it } from "bun:test";
import type { AccessResult, SanitizedCollectionConfig, SanitizedConfig } from "payload";
import { Forbidden } from "payload";

import { handleSlugifyServerFunction } from "./slugify-endpoint.js";

const config = {} as SanitizedConfig;

const buildCollection = (
  read: () => AccessResult,
  fieldRead?: (args: {
    doc?: Record<string, unknown>;
    siblingData?: Record<string, unknown>;
  }) => boolean,
  fields?: SanitizedCollectionConfig["fields"],
) =>
  ({
    slug: "posts",
    fields: fields ?? [
      { name: "title", type: "text" },
      {
        name: "slug",
        type: "text",
        access: fieldRead ? { read: fieldRead as never } : undefined,
        custom: {
          isPayloadSlugField: true,
          source: "title",
          slugify: ({ valueToSlugify }: { valueToSlugify: unknown }) =>
            `custom-${String(valueToSlugify).toLowerCase().replaceAll(" ", "-")}`,
        },
      },
    ],
    access: { read },
  }) as unknown as SanitizedCollectionConfig;

const buildReq = (
  collectionConfig: SanitizedCollectionConfig,
  options: { doc?: Record<string, unknown>; findByIDError?: boolean } = {},
) =>
  ({
    user: { id: "user-1" },
    locale: "en",
    payload: {
      config,
      collections: { posts: { config: collectionConfig } },
      findByID: async () => {
        if (options.findByIDError) throw new Error("Not found");
        return options.doc ?? { id: "post-1" };
      },
    },
  }) as never;

const args = {
  collection: "posts",
  fieldPath: "slug",
  valueToSlugify: "Hello World",
  data: {},
};

describe("handleSlugifyServerFunction collection access", () => {
  it("rejects with 403 when the caller cannot read the collection", async () => {
    const req = buildReq(buildCollection(() => false));

    const error = await handleSlugifyServerFunction(config, args, req).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(Forbidden);
    expect((error as Forbidden).status).toBe(403);
  });

  it("returns the slug when the caller can read the collection", async () => {
    const req = buildReq(buildCollection(() => true));

    await expect(handleSlugifyServerFunction(config, args, req)).resolves.toBe(
      "custom-hello-world",
    );
  });

  it("rejects oversized values", async () => {
    const req = buildReq(buildCollection(() => true));
    await expect(
      handleSlugifyServerFunction(config, { ...args, valueToSlugify: "x".repeat(10_001) }, req),
    ).rejects.toBeInstanceOf(Error);
  });

  it("rejects field paths that do not target a configured custom slugifier", async () => {
    const req = buildReq(buildCollection(() => true));
    await expect(
      handleSlugifyServerFunction(config, { ...args, fieldPath: "title" }, req),
    ).rejects.toBeInstanceOf(Error);
  });

  it("enforces conditional field read access", async () => {
    const req = buildReq(
      buildCollection(
        () => true,
        () => false,
      ),
    );
    await expect(handleSlugifyServerFunction(config, args, req)).rejects.toBeInstanceOf(Forbidden);
  });

  it("fails closed when collection read access returns a query without a target document", async () => {
    const req = buildReq({
      ...buildCollection(() => true),
      access: { read: () => ({ tenant: { equals: "tenant-a" } }) },
    } as unknown as SanitizedCollectionConfig);
    await expect(handleSlugifyServerFunction(config, args, req)).rejects.toBeInstanceOf(Forbidden);
  });

  it("uses the Local API to enforce conditional read access for an existing document", async () => {
    const req = buildReq(
      {
        ...buildCollection(() => ({ tenant: { equals: "tenant-a" } })),
        access: { read: () => ({ tenant: { equals: "tenant-a" } }) },
      } as unknown as SanitizedCollectionConfig,
      { doc: { id: "post-1", tenant: "tenant-a" } },
    );
    await expect(handleSlugifyServerFunction(config, { ...args, id: "post-1" }, req)).resolves.toBe(
      "custom-hello-world",
    );
  });

  it("checks field access against persisted nested sibling data", async () => {
    const nestedFields = [
      { name: "title", type: "text" },
      {
        name: "seo",
        type: "group",
        fields: [
          {
            name: "slug",
            type: "text",
            access: {
              read: ({ siblingData }: { siblingData?: { enabled?: boolean } }) =>
                siblingData?.enabled === true,
            },
            custom: {
              isPayloadSlugField: true,
              source: "title",
              slugify: ({ valueToSlugify }: { valueToSlugify: unknown }) => String(valueToSlugify),
            },
          },
        ],
      },
    ] as unknown as SanitizedCollectionConfig["fields"];
    const collection = buildCollection(() => true, undefined, nestedFields);
    const req = buildReq(collection, { doc: { id: "post-1", seo: { enabled: false } } });
    await expect(
      handleSlugifyServerFunction(
        config,
        { ...args, id: "post-1", fieldPath: "seo.slug", data: { seo: { enabled: true } } },
        req,
      ),
    ).rejects.toBeInstanceOf(Forbidden);
  });
});
