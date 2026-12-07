import { type FlattenedField, getFieldByPath, type PayloadRequest } from "payload";

const LOCALE_MARKER = "<locale>";

type JsonRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is JsonRecord =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * Reads the slug stored for every locale of the document being saved.
 *
 * Payload's `siblingDocWithLocales` is keyed by the slug field itself when the slug is localized
 * directly, and by locale when the slug sits directly inside a localized group or named tab.
 * Payload re-keys that object by field name at every deeper level and drops the locale layer, so
 * one read of the stored document is needed only for slugs nested further below a localized
 * ancestor. That read is never skipped: failing to read other locales must fail the save.
 */
export const readLocaleSlugs = async ({
  entity,
  id,
  path,
  req,
  siblingDocWithLocales,
}: {
  entity: { kind: "collection" | "global"; slug: string; flattenedFields: FlattenedField[] };
  id: unknown;
  path: string[];
  req: PayloadRequest;
  siblingDocWithLocales: unknown;
}): Promise<JsonRecord> => {
  const located = getFieldByPath({
    config: req.payload.config,
    fields: entity.flattenedFields,
    path: path.join("."),
  });
  if (!located) {
    throw new Error(`[payload-slug] Cannot locate slug field "${path.join(".")}".`);
  }

  const segments = located.localizedPath.split(".");
  const marker = segments.indexOf(LOCALE_MARKER);
  if (marker === -1) return {};
  const siblings = isRecord(siblingDocWithLocales) ? siblingDocWithLocales : {};

  // `slug: { [locale]: value }`
  if (marker === segments.length - 1) {
    return isRecord(siblings[segments[marker - 1] as string])
      ? (siblings[segments[marker - 1] as string] as JsonRecord)
      : {};
  }

  // `{ [locale]: { slug: value } }`
  if (marker === segments.length - 2) {
    return Object.fromEntries(
      Object.entries(siblings).map(([locale, sibling]) => [
        locale,
        isRecord(sibling) ? sibling[segments[segments.length - 1] as string] : undefined,
      ]),
    );
  }

  const payload = req.payload;
  const select = { [path[0] as string]: true };
  const stored = (
    entity.kind === "collection"
      ? await payload.findByID({
          collection: entity.slug,
          depth: 0,
          draft: true,
          fallbackLocale: false,
          id: id as number | string,
          locale: "all",
          overrideAccess: true,
          req,
          select,
        } as never)
      : await payload.findGlobal({
          slug: entity.slug,
          depth: 0,
          draft: true,
          fallbackLocale: false,
          locale: "all",
          overrideAccess: true,
          req,
          select,
        } as never)
  ) as JsonRecord;

  const locales = payload.config.localization ? payload.config.localization.localeCodes : [];
  return Object.fromEntries(
    locales.map((locale) => {
      let node: unknown = stored;
      for (const segment of segments) {
        node = isRecord(node) ? node[segment === LOCALE_MARKER ? locale : segment] : undefined;
      }
      return [locale, node];
    }),
  );
};
