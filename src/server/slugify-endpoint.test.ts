import { describe, expect, it } from "bun:test";
import type { SanitizedCollectionConfig, SanitizedConfig } from "payload";
import { Forbidden } from "payload";

import { handleSlugifyServerFunction } from "./slugify-endpoint.js";

const config = {} as SanitizedConfig;

const buildCollection = (read: () => boolean, fieldRead?: () => boolean) =>
  ({
    slug: "posts",
    fields: [
      {
        name: "slug",
        type: "text",
        access: fieldRead ? { read: fieldRead } : undefined,
        custom: {
          slugify: ({ valueToSlugify }: { valueToSlugify: unknown }) =>
            `custom-${String(valueToSlugify).toLowerCase().replaceAll(" ", "-")}`,
        },
      },
    ],
    access: { read: () => read() },
  }) as unknown as SanitizedCollectionConfig;

const buildReq = (collectionConfig: SanitizedCollectionConfig) => ({
  user: { id: "user-1" },
  locale: "en",
  payload: {
    config,
    collections: { posts: { config: collectionConfig } },
  },
});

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
    ).rejects.toThrow("Invalid slugify request");
  });

  it("rejects field paths that do not target a configured custom slugifier", async () => {
    const req = buildReq(buildCollection(() => true));
    await expect(
      handleSlugifyServerFunction(config, { ...args, fieldPath: "title" }, req),
    ).rejects.toThrow("Invalid slug field");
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
});
