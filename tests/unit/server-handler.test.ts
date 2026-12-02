import { describe, expect, it } from "bun:test";
import type { Field } from "payload";
import { slugField } from "../../src/fields/slug-field.js";
import { handleSlugifyServerFunction, slugifyEndpoint } from "../../src/server/slugify-endpoint.js";
import { collectFields } from "../field-tree.js";

const mockConfig = {
  collections: [],
  globals: [],
} as never;

const createReq = (
  fields: Field[],
  locale?: string,
  localization?: { locales: string[]; defaultLocale: string },
) =>
  ({
    user: { id: "1" },
    locale,
    payload: {
      config: { collections: [], globals: [], localization },
      collections: {
        pages: {
          config: {
            fields: [
              { name: "title", type: "text", localized: Boolean(localization) } as Field,
              ...fields,
            ],
            access: { read: () => true },
          },
        },
      },
    },
  }) as never;

const endpointReq = (body: string, values: object = {}) => ({
  user: { id: "1" },
  payload: { config: mockConfig },
  headers: new Headers(),
  body: new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(body));
      controller.close();
    },
  }),
  ...values,
});

describe("handleSlugifyServerFunction", () => {
  it("rejects unauthenticated requests", async () => {
    await expect(
      handleSlugifyServerFunction(
        mockConfig,
        {
          collection: "pages",
          fieldPath: "slug",
          valueToSlugify: "Title",
          data: {},
        },
        {
          user: undefined,
          payload: {
            config: mockConfig,
            collections: {},
          },
        } as never,
      ),
    ).rejects.toThrow();
  });

  it("invokes configured custom slugify for schema path", async () => {
    const row = slugField({
      source: "title",
      slugify: ({ valueToSlugify }) => `custom-${String(valueToSlugify)}`,
    });
    const slugFieldConfig = collectFields(row).find(
      (f) => "name" in f && f.name === "slug",
    ) as Field;

    const req = {
      user: { id: "1" },
      payload: {
        config: mockConfig,
        collections: {
          pages: {
            config: {
              fields: [{ name: "title", type: "text" }, row],
              access: { read: () => true },
            },
          },
        },
      },
    };

    const result = await handleSlugifyServerFunction(
      mockConfig,
      {
        collection: "pages",
        fieldPath: "slug",
        valueToSlugify: "Hello",
        data: { title: "Hello" },
      },
      req as never,
    );

    expect(result).toBe("custom-Hello");
    expect(slugFieldConfig?.custom?.slugify).toBeDefined();
  });

  it("resolves the Admin schema path including Payload's generated collection index segment", async () => {
    const row = slugField({
      source: "title",
      slugify: ({ valueToSlugify }) => `custom-${String(valueToSlugify)}`,
    });
    await expect(
      handleSlugifyServerFunction(
        mockConfig,
        {
          collection: "pages",
          fieldPath: "pages._index-1.slug",
          valueToSlugify: "Admin title",
          data: { title: "Admin title" },
        },
        createReq([row]),
      ),
    ).resolves.toBe("custom-Admin title");
  });

  it("runs a custom slugifier with the request locale", async () => {
    const row = slugField({
      source: "title",
      localized: true,
      slugify: ({ valueToSlugify, req }) => `${req.locale}-${String(valueToSlugify).toLowerCase()}`,
    });
    const result = await handleSlugifyServerFunction(
      {
        collections: [],
        globals: [],
        localization: { locales: ["en", "de"], defaultLocale: "en" },
      } as never,
      {
        collection: "pages",
        fieldPath: "slug",
        valueToSlugify: "Übung",
        data: { title: "Übung" },
      },
      createReq([row], "de", { locales: ["en", "de"], defaultLocale: "en" }),
    );

    expect(result).toBe("de-übung");
  });

  it("rejects an unknown collection", async () => {
    await expect(
      handleSlugifyServerFunction(
        mockConfig,
        {
          collection: "missing",
          fieldPath: "slug",
          valueToSlugify: "Title",
          data: {},
        },
        createReq([]),
      ),
    ).rejects.toBeInstanceOf(Error);
  });

  it("rejects an unknown slug field", async () => {
    await expect(
      handleSlugifyServerFunction(
        mockConfig,
        {
          collection: "pages",
          fieldPath: "missing",
          valueToSlugify: "Title",
          data: {},
        },
        createReq([]),
      ),
    ).rejects.toBeInstanceOf(Error);
  });

  it("serves the slug as JSON through the endpoint handler", async () => {
    const row = slugField({
      source: "title",
      slugify: ({ valueToSlugify, req }) => `${req.locale}-${valueToSlugify}`,
    });
    // Payload may initialize an endpoint request to its default locale before this handler runs.
    const payloadReq = createReq([row], "en");
    const req = endpointReq(
      JSON.stringify({
        collection: "pages",
        fieldPath: "slug",
        valueToSlugify: "Hello World",
        data: {},
        locale: "fr",
      }),
      payloadReq as object,
    );
    const response = await slugifyEndpoint.handler(req as never);
    expect(await response.json()).toEqual({ slug: "fr-Hello World" });
  });

  it("answers 403 for an anonymous endpoint call", async () => {
    const req = endpointReq(JSON.stringify({ collection: "pages", fieldPath: "slug", data: {} }), {
      user: null,
    });
    const response = await slugifyEndpoint.handler(req as never);
    expect(response.status).toBe(401);
  });

  it("rejects malformed and oversized request bodies without exposing exceptions", async () => {
    for (const body of ["{", " ".repeat(64_001)]) {
      const req = endpointReq(body);
      const response = await slugifyEndpoint.handler(req as never);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "Invalid slugify request" });
    }
  });

  it("accepts valid bodies below and exactly at the byte limit", async () => {
    const row = slugField({
      source: "title",
      slugify: ({ valueToSlugify }) => String(valueToSlugify),
    });
    const payloadReq = createReq([row]);
    const json = JSON.stringify({
      collection: "pages",
      fieldPath: "slug",
      valueToSlugify: "é",
      data: {},
    });
    const encoded = new TextEncoder().encode(json);
    const atLimit = `${json}${" ".repeat(64_000 - encoded.byteLength)}`;

    for (const body of [json, atLimit]) {
      const req = endpointReq(body, payloadReq as object);
      const response = await slugifyEndpoint.handler(req as never);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ slug: "é" });
    }
  });

  it("enforces the byte limit for multibyte UTF-8 data with an absent length header", async () => {
    let reads = 0;
    const req = {
      user: { id: "1" },
      payload: { config: mockConfig },
      headers: new Headers(),
      body: new ReadableStream<Uint8Array>({
        pull(controller) {
          reads += 1;
          controller.enqueue(new TextEncoder().encode("é".repeat(32_001)));
          controller.close();
        },
      }),
    };

    const response = await slugifyEndpoint.handler(req as never);
    expect(response.status).toBe(400);
    expect(reads).toBe(1);
  });

  it("rejects actual bytes beyond a smaller declared Content-Length", async () => {
    const req = endpointReq(" ".repeat(64_001), {
      headers: new Headers({ "content-length": "1" }),
    });
    const response = await slugifyEndpoint.handler(req as never);
    expect(response.status).toBe(400);
  });

  it("returns a sanitized failure when reading the request stream fails", async () => {
    const req = {
      user: { id: "1" },
      payload: { config: mockConfig },
      headers: new Headers(),
      body: new ReadableStream<Uint8Array>({
        pull(controller) {
          controller.error(new Error("private stream detail"));
        },
      }),
    };
    const response = await slugifyEndpoint.handler(req as never);
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Slug generation failed" });
  });

  it("rejects an oversized declared body without waiting for cancellation", async () => {
    const req = {
      user: { id: "1" },
      payload: { config: mockConfig },
      headers: new Headers({ "content-length": "64001" }),
      body: new ReadableStream<Uint8Array>({
        cancel() {
          return new Promise<void>(() => {});
        },
      }),
    };
    const result = await Promise.race([
      slugifyEndpoint.handler(req as never),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("reader stalled")), 100)),
    ]);
    expect(result.status).toBe(400);
  });

  it("rejects a chunked oversized body without waiting for cancellation", async () => {
    let reads = 0;
    const req = {
      user: { id: "1" },
      payload: { config: mockConfig },
      headers: new Headers(),
      body: new ReadableStream<Uint8Array>({
        pull(controller) {
          reads += 1;
          controller.enqueue(new Uint8Array(64_001));
        },
        cancel() {
          return new Promise<void>(() => {});
        },
      }),
    };
    const result = await Promise.race([
      slugifyEndpoint.handler(req as never),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("reader stalled")), 100)),
    ]);
    expect(result.status).toBe(400);
    expect(reads).toBe(1);
  });

  it("keeps cancellation failures from changing the oversized-request response", async () => {
    const declared = {
      user: { id: "1" },
      payload: { config: mockConfig },
      headers: new Headers({ "content-length": "64001" }),
      body: new ReadableStream<Uint8Array>({
        cancel() {
          return Promise.reject(new Error("private cancellation detail"));
        },
      }),
    };
    const chunked = {
      user: { id: "1" },
      payload: { config: mockConfig },
      headers: new Headers(),
      body: new ReadableStream<Uint8Array>({
        pull(controller) {
          controller.enqueue(new Uint8Array(64_001));
        },
        cancel() {
          return Promise.reject(new Error("private cancellation detail"));
        },
      }),
    };

    for (const req of [declared, chunked]) {
      const response = await slugifyEndpoint.handler(req as never);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "Invalid slugify request" });
    }
  });

  it("cancels the request stream as soon as the byte limit is exceeded", async () => {
    let reads = 0;
    let cancelled = false;
    const req = {
      user: { id: "1" },
      payload: { config: mockConfig },
      headers: new Headers(),
      body: new ReadableStream<Uint8Array>({
        pull(controller) {
          reads += 1;
          controller.enqueue(new Uint8Array(64_001));
        },
        cancel() {
          cancelled = true;
        },
      }),
    };

    const response = await slugifyEndpoint.handler(req as never);

    expect(response.status).toBe(400);
    expect(reads).toBe(1);
    expect(cancelled).toBe(true);
  });

  it("rejects an oversized declared length before reading the body", async () => {
    let reads = 0;
    let cancelled = false;
    const req = {
      user: { id: "1" },
      payload: { config: mockConfig },
      headers: new Headers({ "content-length": "64001" }),
      body: new ReadableStream<Uint8Array>({
        pull(controller) {
          reads += 1;
          controller.enqueue(new Uint8Array([123]));
        },
        cancel() {
          cancelled = true;
        },
      }),
    };

    const response = await slugifyEndpoint.handler(req as never);

    expect(response.status).toBe(400);
    expect(reads).toBe(0);
    expect(cancelled).toBe(true);
  });

  it("does not expose exceptions thrown by a custom slugifier", async () => {
    const row = slugField({
      source: "title",
      slugify: () => {
        throw new Error("private implementation detail");
      },
    });
    const req = endpointReq(
      JSON.stringify({
        collection: "pages",
        fieldPath: "slug",
        valueToSlugify: "Secret",
        data: {},
      }),
      createReq([row]) as object,
    );
    const response = await slugifyEndpoint.handler(req as never);
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Slug generation failed" });
  });
});
