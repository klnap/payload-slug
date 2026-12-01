import {
  addLocalesToRequestFromData,
  type Endpoint,
  executeAccess,
  Forbidden,
  flattenAllFields,
  getFieldByPath,
  type SanitizedCollectionConfig,
  type SanitizedConfig,
  UnauthorizedError,
} from "payload";

export type SlugifyServerFunctionArgs = {
  collection: string;
  fieldPath: string;
  valueToSlugify: unknown;
  data: Record<string, unknown>;
  locale?: string;
  "fallback-locale"?: string | null;
};

type HandlerArgs = SlugifyServerFunctionArgs & {
  req: {
    user?: unknown;
    locale?: unknown;
    payload: {
      config: SanitizedConfig;
      collections: Record<string, { config: SanitizedCollectionConfig }>;
    };
  };
};

export const handleSlugifyServerFunction = async (
  config: SanitizedConfig,
  args: SlugifyServerFunctionArgs,
  req: HandlerArgs["req"],
): Promise<string | undefined> => {
  if (!req.user) {
    throw new UnauthorizedError();
  }

  const { collection, fieldPath, valueToSlugify, data } = args;

  if (
    typeof collection !== "string" ||
    collection.length > 128 ||
    typeof fieldPath !== "string" ||
    fieldPath.length > 256 ||
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    (typeof valueToSlugify === "string" && valueToSlugify.length > 10_000)
  ) {
    throw new Error("Invalid slugify request");
  }

  const collectionConfig = req.payload.collections[collection]?.config;
  if (!collectionConfig) {
    throw new Error(`Unknown collection: ${collection}`);
  }

  // Why: this endpoint slugifies caller-supplied data, so it must not work for callers who cannot read the collection.
  await executeAccess({ collectionConfig, req: req as never }, collectionConfig.access.read);

  const flattened = flattenAllFields({ fields: collectionConfig.fields });
  const resolved = getFieldByPath({
    config,
    fields: flattened,
    path: fieldPath,
  });

  if (!resolved?.field) {
    throw new Error("Invalid slug field");
  }

  const customSlugify = resolved.field.custom?.slugify;
  if (
    resolved.field.name !== "slug" ||
    resolved.field.type !== "text" ||
    typeof customSlugify !== "function"
  ) {
    throw new Error("Field does not support custom slugification");
  }
  const fieldReadAccess = resolved.field.access?.read;
  const siblingData = fieldPath
    .split(".")
    .slice(0, -1)
    .reduce<unknown>((current, key) => {
      if (!current || typeof current !== "object" || Array.isArray(current)) return undefined;
      return (current as Record<string, unknown>)[key];
    }, data);
  if (
    typeof fieldReadAccess === "function" &&
    !(await fieldReadAccess({ data, siblingData, req: req as never } as never))
  ) {
    throw new Forbidden();
  }
  return await customSlugify({ valueToSlugify, data, req: req as never });
};

export const SLUGIFY_ENDPOINT_PATH = "/payload-slug/slugify" as const;

/** Registered by `slug()`; the admin field calls it to preview Auto slugs from a custom `slugify`. */
export const slugifyEndpoint: Endpoint = {
  path: SLUGIFY_ENDPOINT_PATH,
  method: "post",
  handler: async (req) => {
    try {
      const rawBody = await req.text?.();
      if (typeof rawBody !== "string") throw new Error("Invalid slugify request");
      if (new TextEncoder().encode(rawBody).byteLength > 64_000) {
        throw new Error("Invalid slugify request");
      }
      const body: unknown = JSON.parse(rawBody);
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        throw new Error("Invalid slugify request");
      }
      req.data = body as Record<string, unknown>;
      await addLocalesToRequestFromData(req);
      const args = body as SlugifyServerFunctionArgs;
      const slug = await handleSlugifyServerFunction(req.payload.config, args, req);
      return Response.json({ slug });
    } catch (error) {
      const status = error instanceof UnauthorizedError || error instanceof Forbidden ? 403 : 400;
      return Response.json(
        { error: status === 403 ? "Forbidden" : "Invalid slugify request" },
        { status },
      );
    }
  },
};
