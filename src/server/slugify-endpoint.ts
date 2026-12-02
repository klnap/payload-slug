import {
  addLocalesToRequestFromData,
  type Endpoint,
  executeAccess,
  Forbidden,
  flattenAllFields,
  getFieldByPath,
  NotFound,
  type PayloadRequest,
  type SanitizedConfig,
  UnauthorizedError,
} from "payload";
import {
  type SlugSchemaField,
  validateSlugSourceLocalization,
} from "../fields/validate-slug-source-localization.js";

class InvalidSlugifyRequestError extends Error {}
class SlugifyCallbackError extends Error {}

const MAX_SLUGIFY_REQUEST_BODY_BYTES = 64_000;

const readBoundedRequestBody = async (req: PayloadRequest): Promise<string> => {
  const declaredLength = req.headers?.get("content-length");
  if (
    declaredLength &&
    /^\d+$/.test(declaredLength) &&
    Number(declaredLength) > MAX_SLUGIFY_REQUEST_BODY_BYTES
  ) {
    // The request body's cancellation algorithm is supplied by the transport. Do not let a
    // stalled cancellation delay the bounded rejection path.
    void req.body?.cancel().catch(() => undefined);
    throw new InvalidSlugifyRequestError();
  }

  if (!req.body) return "";

  const reader = req.body.getReader();
  const bytes = new Uint8Array(MAX_SLUGIFY_REQUEST_BODY_BYTES);
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.byteLength > MAX_SLUGIFY_REQUEST_BODY_BYTES - length) {
        // Cancellation is best-effort: a custom or slow stream source must not hold the
        // response open after the byte limit has already been exceeded.
        void reader.cancel().catch(() => undefined);
        throw new InvalidSlugifyRequestError();
      }
      bytes.set(value, length);
      length += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }

  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, length));
  } catch {
    throw new InvalidSlugifyRequestError();
  }
};

const resolveConfiguredFieldPath = (collection: string, schemaPath: string): string => {
  const segments = schemaPath.split(".").filter(Boolean);
  if (segments[0] === collection) segments.shift();
  const fieldSegments = segments.filter((segment) => !/^_index-\d+$/.test(segment));
  return fieldSegments.join(".");
};

export type SlugifyServerFunctionArgs = {
  collection: string;
  fieldPath: string;
  valueToSlugify: unknown;
  data: Record<string, unknown>;
  id?: number | string;
  locale?: string;
  "fallback-locale"?: string | null;
};

type HandlerArgs = SlugifyServerFunctionArgs & { req: PayloadRequest };

export const handleSlugifyServerFunction = async (
  config: SanitizedConfig,
  args: SlugifyServerFunctionArgs,
  req: HandlerArgs["req"],
): Promise<string | undefined> => {
  if (!req.user) {
    throw new UnauthorizedError();
  }

  const { collection, fieldPath, valueToSlugify, data, id } = args;

  if (
    typeof collection !== "string" ||
    collection.length > 128 ||
    typeof fieldPath !== "string" ||
    fieldPath.length > 256 ||
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    (typeof valueToSlugify === "string" && valueToSlugify.length > 10_000) ||
    (id !== undefined &&
      ((typeof id !== "string" && typeof id !== "number") || String(id).length > 256)) ||
    (args.locale !== undefined && (typeof args.locale !== "string" || args.locale.length > 64)) ||
    (args["fallback-locale"] !== undefined &&
      args["fallback-locale"] !== null &&
      (typeof args["fallback-locale"] !== "string" || args["fallback-locale"].length > 64))
  ) {
    throw new InvalidSlugifyRequestError();
  }

  const collectionConfig = req.payload.collections[collection]?.config;
  if (!collectionConfig) {
    throw new InvalidSlugifyRequestError();
  }

  let doc: Record<string, unknown> | undefined;
  if (id !== undefined) {
    try {
      doc = await req.payload.findByID({
        collection,
        id,
        depth: 0,
        draft: true,
        overrideAccess: false,
        req,
      } as never);
    } catch (error) {
      if (!(error instanceof Forbidden) && !(error instanceof NotFound)) throw error;
      throw new Forbidden();
    }
  } else {
    // Query constraints cannot authorize a document that does not exist yet. Fail closed instead
    // of treating an AccessResult object as boolean true.
    const collectionAccess = await executeAccess(
      { collectionConfig, data, req: req as never },
      collectionConfig.access.read,
    );
    if (collectionAccess !== true) throw new Forbidden();
  }

  const flattened = flattenAllFields({ fields: collectionConfig.fields });
  const configuredFieldPath = resolveConfiguredFieldPath(collection, fieldPath);
  const resolved = getFieldByPath({
    config,
    fields: flattened,
    path: configuredFieldPath,
  });

  if (!resolved?.field) {
    throw new InvalidSlugifyRequestError();
  }

  const customSlugify = resolved.field.custom?.slugify;
  if (
    resolved.field.name !== "slug" ||
    resolved.field.type !== "text" ||
    resolved.field.custom?.isPayloadSlugField !== true ||
    typeof customSlugify !== "function"
  ) {
    throw new InvalidSlugifyRequestError();
  }

  const checkFieldReadAccess = async (path: string) => {
    const segments = path.split(".").filter(Boolean);
    const accessData = doc ? undefined : data;
    const siblingRoot = doc ?? data;
    for (let index = 1; index <= segments.length; index += 1) {
      const fieldPath = segments.slice(0, index).join(".");
      const field = getFieldByPath({ config, fields: flattened, path: fieldPath })?.field;
      if (!field) throw new InvalidSlugifyRequestError();
      const read = field.access?.read;
      if (typeof read !== "function") continue;
      const siblingData = segments.slice(0, index - 1).reduce<unknown>((current, key) => {
        if (!current || typeof current !== "object" || Array.isArray(current)) return undefined;
        return (current as Record<string, unknown>)[key];
      }, siblingRoot);
      const allowed = await read({
        data: accessData,
        doc,
        siblingData,
        req: req as never,
      } as never);
      if (!allowed) throw new Forbidden();
    }
  };

  await checkFieldReadAccess(configuredFieldPath);
  const source = resolved.field.custom?.source;
  if (typeof source !== "string" || !source) throw new InvalidSlugifyRequestError();
  const sourceSegments = source.split(".").filter(Boolean);
  for (let index = 1; index <= sourceSegments.length; index += 1) {
    const sourcePath = sourceSegments.slice(0, index).join(".");
    if (!getFieldByPath({ config, fields: flattened, path: sourcePath })?.field) {
      throw new InvalidSlugifyRequestError();
    }
  }
  await checkFieldReadAccess(source);
  if (
    validateSlugSourceLocalization({
      fields: collectionConfig.fields as SlugSchemaField[],
      localizationEnabled: Boolean(config.localization),
      slugLocalized: resolved.field.custom?.slugLocalized === true,
      slugPath: configuredFieldPath,
      source,
    })
  ) {
    throw new InvalidSlugifyRequestError();
  }
  try {
    return await customSlugify({ valueToSlugify, data, req: req as never });
  } catch {
    throw new SlugifyCallbackError();
  }
};

export const SLUGIFY_ENDPOINT_PATH = "/payload-slug/slugify" as const;

/** Registered by `slug()`; the admin field calls it to preview Auto slugs from a custom `slugify`. */
export const slugifyEndpoint: Endpoint = {
  path: SLUGIFY_ENDPOINT_PATH,
  method: "post",
  handler: async (req) => {
    try {
      const rawBody = await readBoundedRequestBody(req);
      let body: unknown;
      try {
        body = JSON.parse(rawBody);
      } catch {
        throw new InvalidSlugifyRequestError();
      }
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        throw new InvalidSlugifyRequestError();
      }
      req.data = body as Record<string, unknown>;
      // Payload may initialize req.locale from the admin request's default locale before
      // custom endpoint handlers run. The content locale chosen in the field form is the
      // authoritative context for this preview, so let Payload sanitize it from the body.
      if (typeof (body as SlugifyServerFunctionArgs).locale === "string") {
        req.locale = undefined;
      }
      req.fallbackLocale = undefined;
      await addLocalesToRequestFromData(req);
      const args = body as SlugifyServerFunctionArgs;
      const slug = await handleSlugifyServerFunction(req.payload.config, args, req);
      return Response.json({ slug });
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        return Response.json({ error: "Authentication required" }, { status: 401 });
      }
      if (error instanceof Forbidden) return Response.json({ error: "Forbidden" }, { status: 403 });
      if (error instanceof InvalidSlugifyRequestError) {
        return Response.json({ error: "Invalid slugify request" }, { status: 400 });
      }
      return Response.json({ error: "Slug generation failed" }, { status: 500 });
    }
  },
};
