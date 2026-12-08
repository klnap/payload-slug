import { type Field, ValidationError } from "payload";
import { SLUG_FIELD_IMPORT_PATH } from "../integration/import-map-paths.js";
import type {
  SlugFieldArgs,
  SlugFieldClientProps,
  SlugifyFieldCustom,
  SlugifyFunction,
} from "../types.js";
import { generateSlugFromValue } from "./generate-slug.js";
import { readLocaleSlugs } from "./read-locale-slugs.js";
import { resolveAutoFromSource } from "./resolve-auto-from-source.js";
import { documentPathIsPresent, resolveDocumentPath } from "./resolve-document-path.js";
import { resolveSlugMode } from "./slug-mode.js";
import {
  isSlugEffectivelyLocalized,
  type SlugSchemaField,
  validateSlugSourceLocalization,
} from "./validate-slug-source-localization.js";

const SLUG_EMPTY_MESSAGE = "Add a source value or enter a manual slug before publishing.";
const DRAFT_PLACEHOLDER_PREFIX = "__payload-slug-draft__-";

const getLocaleStatus = (status: unknown, locale?: string | null): unknown => {
  if (!status || typeof status !== "object" || Array.isArray(status)) return status;
  if (locale && Object.hasOwn(status, locale)) {
    return (status as Record<string, unknown>)[locale];
  }
  return undefined;
};

const buildDraftPlaceholderSlug = (
  req: { locale?: string | null },
  slugLocalized: boolean,
): string => {
  const token = globalThis.crypto.randomUUID();
  if (!slugLocalized) return `${DRAFT_PLACEHOLDER_PREFIX}${token}`;
  const locale =
    typeof req.locale === "string" && req.locale.trim() ? req.locale.trim() : "default";
  return `${DRAFT_PLACEHOLDER_PREFIX}${token}-${locale}`;
};

/**
 * `locale`: the placeholder carries a `-<locale>` suffix. `inherited`: the slug is localized only
 * through an ancestor, so placeholders written before that was recognized have no suffix and are
 * still reserved. `none`: the slug is not localized.
 */
type PlaceholderScope = "inherited" | "locale" | "none";

const isDraftPlaceholderSlug = (
  value: unknown,
  req: { locale?: string | null },
  scope: PlaceholderScope,
  documentID?: unknown,
): value is string => {
  if (typeof value !== "string") return false;
  const locale =
    typeof req.locale === "string" && req.locale.trim() ? req.locale.trim() : "default";
  const escaped = locale.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const localeSuffix =
    scope === "none" ? "" : scope === "locale" ? `-${escaped}` : `(?:-${escaped})?`;
  const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";
  const currentMarker = new RegExp(`^${DRAFT_PLACEHOLDER_PREFIX}${uuid}${localeSuffix}$`, "i");
  if (currentMarker.test(value)) return true;

  // Recognize only the exact legacy values produced by the previous implementation. Ordinary
  // `draft-*` slugs remain valid; this narrow legacy namespace is reserved during draft publication.
  const legacyRandomMarker = new RegExp(`^draft-${uuid}${localeSuffix}$`, "i");
  const legacyIDMarker =
    (typeof documentID === "string" && documentID) || typeof documentID === "number"
      ? new RegExp(
          `^draft-${String(documentID).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}${localeSuffix}$`,
        )
      : undefined;
  return legacyRandomMarker.test(value) || legacyIDMarker?.test(value) === true;
};

const produceSlugValue = async (
  slugifyFn: SlugifyFunction | undefined,
  valueToSlugify: unknown,
  data: Record<string, unknown>,
  req: Parameters<SlugifyFunction>[0]["req"],
  slugLocalized: boolean,
): Promise<string | undefined> => {
  if (slugifyFn) {
    return await slugifyFn({ valueToSlugify, data, req });
  }

  return generateSlugFromValue(valueToSlugify, { localized: slugLocalized, locale: req.locale });
};

export const slugField = ({
  source,
  slugify,
  localized = false,
  modeToggle = false,
}: SlugFieldArgs): Field => {
  const usesCustomSlugify = typeof slugify === "function";

  const slugCustom: SlugifyFieldCustom = {
    isPayloadSlugField: true,
    source,
    slugLocalized: localized,
  };
  if (usesCustomSlugify) {
    slugCustom.slugify = slugify;
  }

  const clientProps: SlugFieldClientProps = {
    source,
    usesCustomSlugify,
    slugLocalized: localized,
    modeToggle,
  };

  const slug: Field = {
    name: "slug",
    type: "text",
    required: true,
    unique: true,
    index: true,
    localized,
    admin: {
      components: {
        Field: {
          path: SLUG_FIELD_IMPORT_PATH,
          clientProps,
        },
      },
    },
    custom: slugCustom,
    hooks: {
      beforeChange: [
        async ({
          value,
          data,
          originalDoc,
          siblingData,
          previousSiblingDoc,
          siblingDocWithLocales,
          previousValue,
          path,
          schemaPath,
          collection,
          global,
          field,
          operation,
          req,
        }) => {
          const operationData = (data ?? {}) as Record<string, unknown>;
          const original = originalDoc as Record<string, unknown> | null | undefined;
          const hasValue = typeof value === "string" && value.trim() !== "";
          const priorValue =
            previousValue !== undefined
              ? previousValue
              : Array.isArray(path) && path.length > 1
                ? undefined
                : original?.slug;
          const fieldPath = Array.isArray(path) ? path.join(".") : "slug";
          const schemaFields = (collection?.fields ?? global?.fields ?? []) as SlugSchemaField[];
          const slugLocalized = localized || field.custom?.slugLocalized === true;
          const localizationError = validateSlugSourceLocalization({
            fields: schemaFields,
            localizationEnabled: Boolean(req.payload.config.localization),
            slugLocalized,
            slugPath: schemaPath,
            source,
          });
          if (localizationError) {
            throw new ValidationError({
              errors: [{ message: localizationError, path: fieldPath }],
            });
          }

          // A localized ancestor localizes the slug even when `localized` is false on the slug itself.
          const effectiveLocalized = isSlugEffectivelyLocalized(
            schemaFields,
            schemaPath,
            slugLocalized,
          );

          const placeholderScope: PlaceholderScope = !effectiveLocalized
            ? "none"
            : slugLocalized
              ? "locale"
              : "inherited";
          const originalSlug =
            typeof priorValue === "string" && priorValue.trim() ? priorValue : undefined;
          const slugMode = modeToggle
            ? resolveSlugMode({
                operation,
                siblingData: siblingData as Record<string, unknown> | undefined,
                previousSiblingDoc: previousSiblingDoc as Record<string, unknown> | undefined,
              })
            : "manual";
          const locale = req.locale;
          const previousStatus = getLocaleStatus(original?._status, locale);
          const currentStatus = getLocaleStatus(operationData._status, locale);
          const isPublishing =
            operation === "update" && previousStatus === "draft" && currentStatus === "published";
          const previousMode = previousSiblingDoc?.slugMode;
          const switchedToAuto = modeToggle && slugMode === "auto" && previousMode === "manual";
          const sourceValue = resolveAutoFromSource(source, operationData, original);
          const sourceWasSubmitted = documentPathIsPresent(operationData, source);
          const sourceChanged =
            sourceWasSubmitted && !Object.is(sourceValue, resolveDocumentPath(original, source));
          const isPlaceholder =
            previousStatus === "draft" &&
            isDraftPlaceholderSlug(originalSlug, req, placeholderScope, original?.id);
          const localizedSlugValues =
            effectiveLocalized && isPublishing
              ? await readLocaleSlugs({
                  entity: collection
                    ? { kind: "collection", ...collection }
                    : { kind: "global", ...(global as NonNullable<typeof global>) },
                  id: original?.id,
                  path: Array.isArray(path) ? path.map(String) : [],
                  req,
                  siblingDocWithLocales,
                })
              : {};
          const unpublishedLocalePlaceholder = Object.entries(localizedSlugValues).some(
            ([localeCode, localizedSlug]) =>
              localeCode !== locale &&
              isDraftPlaceholderSlug(
                localizedSlug,
                { locale: localeCode },
                placeholderScope,
                original?.id,
              ),
          );

          if (unpublishedLocalePlaceholder) {
            throw new ValidationError({
              errors: [
                {
                  message:
                    "Complete each draft locale with a source or a manual slug before publishing.",
                  path: fieldPath,
                },
              ],
            });
          }

          if (
            isPublishing &&
            isPlaceholder &&
            slugMode !== "auto" &&
            (!hasValue || value === previousValue)
          ) {
            throw new ValidationError({
              errors: [
                {
                  message: "Replace the temporary draft slug with a manual slug before publishing.",
                  path: fieldPath,
                },
              ],
            });
          }

          // Auto only regenerates when its source or mode changes. The exact UUID placeholder is
          // an internal reserved value; ordinary user slugs such as `draft-custom` are untouched.
          const shouldRegeneratePlaceholder = isPlaceholder;
          const generate = modeToggle
            ? slugMode === "auto" &&
              (operation === "create" ||
                (sourceChanged && previousStatus === "draft") ||
                switchedToAuto ||
                shouldRegeneratePlaceholder ||
                (!hasValue && !originalSlug))
            : (!hasValue && !(value === undefined && originalSlug)) || shouldRegeneratePlaceholder;

          if (!generate) {
            if (value === previousValue && originalSlug) return originalSlug;
            if (!hasValue) return value === undefined ? originalSlug : value;

            const normalized = await produceSlugValue(
              slugify,
              (value as string).replace(/\s+/g, "-"),
              operationData,
              req,
              effectiveLocalized,
            );

            if (normalized?.trim()) return normalized;

            // Never store the raw input: it may contain characters the slug rules reject.
            throw new ValidationError({
              errors: [{ message: SLUG_EMPTY_MESSAGE, path: fieldPath }],
            });
          }

          const generated = await produceSlugValue(
            slugify,
            sourceValue,
            operationData,
            req,
            effectiveLocalized,
          );

          if (generated?.trim()) {
            return generated;
          }

          if (isPublishing && isPlaceholder) {
            throw new ValidationError({
              errors: [
                {
                  message:
                    "Add a source value or replace the temporary draft slug before publishing.",
                  path: fieldPath,
                },
              ],
            });
          }

          // Draft autosave on create often runs before `source` has a value — use a unique
          // placeholder so `unique` + `required` do not fail; real slug is generated once title exists.
          if (hasValue && value !== previousValue) {
            const normalized = await produceSlugValue(
              slugify,
              (value as string).replace(/\s+/g, "-"),
              operationData,
              req,
              effectiveLocalized,
            );
            if (normalized?.trim()) return normalized;
            throw new ValidationError({
              errors: [{ message: SLUG_EMPTY_MESSAGE, path: fieldPath }],
            });
          }

          if (operation === "create") {
            if (currentStatus === "draft")
              return buildDraftPlaceholderSlug(req, effectiveLocalized);
            throw new ValidationError({
              errors: [{ message: SLUG_EMPTY_MESSAGE, path: fieldPath }],
            });
          }

          return originalSlug ?? value;
        },
      ],
    },
  };

  if (!modeToggle) return slug;

  return {
    type: "row",
    admin: { className: "slug-field-row" },
    fields: [
      {
        name: "slugMode",
        type: "select",
        defaultValue: "auto",
        options: [
          { label: "Auto", value: "auto" },
          { label: "Manual", value: "manual" },
        ],
        localized,
        admin: { hidden: true },
      },
      slug,
    ],
  };
};
