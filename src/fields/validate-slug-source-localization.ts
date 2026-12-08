export type SlugSchemaField = {
  custom?: {
    isPayloadSlugField?: boolean;
    source?: string;
    slugLocalized?: boolean;
  };
  fields?: SlugSchemaField[];
  localized?: boolean;
  name?: string;
  tabs?: Array<{
    fields: SlugSchemaField[];
    localized?: boolean;
    name?: string;
  }>;
  type: string;
};

type ResolvedSchemaField = {
  effectivelyLocalized: boolean;
  field: SlugSchemaField;
};

type SchemaPathResult = ResolvedSchemaField | { unsupported: true } | undefined;

const resolveSchemaPath = (
  fields: SlugSchemaField[],
  segments: string[],
  parentLocalized = false,
): SchemaPathResult => {
  if (segments.length === 0) return undefined;

  for (const field of fields) {
    const effectivelyLocalized = parentLocalized || field.localized === true;

    if (
      field.type === "row" ||
      field.type === "collapsible" ||
      (field.type === "group" && !field.name)
    ) {
      const nested = resolveSchemaPath(field.fields ?? [], segments, effectivelyLocalized);
      if (nested) return nested;
      continue;
    }

    if (field.type === "tabs") {
      for (const tab of field.tabs ?? []) {
        const tabLocalized = effectivelyLocalized || tab.localized === true;
        const namedTab = typeof tab.name === "string" && tab.name.length > 0;
        if (namedTab) {
          if (segments[0] !== tab.name) continue;
          const nested = resolveSchemaPath(tab.fields, segments.slice(1), tabLocalized);
          if (nested) return nested;
        } else {
          const nested = resolveSchemaPath(tab.fields, segments, tabLocalized);
          if (nested) return nested;
        }
      }
      continue;
    }

    if (field.name !== segments[0]) continue;
    if (segments.length === 1) return { field, effectivelyLocalized };
    if (field.type === "array" || field.type === "blocks") return { unsupported: true };

    const nested = resolveSchemaPath(field.fields ?? [], segments.slice(1), effectivelyLocalized);
    if (nested) return nested;
  }

  return undefined;
};

/** Slug localization as Payload stores it: its own `localized` flag or any localized ancestor. */
export const isSlugEffectivelyLocalized = (
  fields: SlugSchemaField[],
  slugPath: string | string[],
  slugLocalized: boolean,
): boolean => {
  const resolved = resolveSchemaPath(fields, slugSegments(slugPath));
  return (
    slugLocalized ||
    (resolved !== undefined && "effectivelyLocalized" in resolved
      ? resolved.effectivelyLocalized
      : false)
  );
};

const slugSegments = (slugPath: string | string[]): string[] =>
  (Array.isArray(slugPath) ? slugPath : slugPath.split("."))
    .filter(Boolean)
    .filter((segment) => !/^_index-\d+$/.test(segment));

export const validateSlugSourceLocalization = ({
  fields,
  localizationEnabled,
  slugLocalized,
  slugPath,
  source,
}: {
  fields: SlugSchemaField[];
  localizationEnabled: boolean;
  slugLocalized: boolean;
  slugPath: string | string[];
  source: string;
}): string | undefined => {
  const resolvedSlug = resolveSchemaPath(fields, slugSegments(slugPath));

  if (!resolvedSlug || "unsupported" in resolvedSlug) {
    return `Slug field path "${Array.isArray(slugPath) ? slugPath.join(".") : slugPath}" does not exist in this schema.`;
  }

  const isLocalizedSlug = slugLocalized || resolvedSlug.effectivelyLocalized;
  if (isLocalizedSlug && !localizationEnabled) {
    return "This slug is localized, but Payload localization is not configured.";
  }

  const sourceSegments = source.split(".");
  if (!source.trim() || sourceSegments.some((segment) => !segment)) {
    return "The slug source must be a non-empty field path.";
  }

  const resolvedSource = resolveSchemaPath(fields, sourceSegments);
  if (!resolvedSource) {
    return `Slug source "${source}" does not match a field in this schema.`;
  }
  if ("unsupported" in resolvedSource) {
    return `Slug source "${source}" cannot traverse an array or blocks field.`;
  }
  if (isLocalizedSlug && !resolvedSource.effectivelyLocalized) {
    return `Localized slug source "${source}" must be localized directly or through a parent field.`;
  }

  return undefined;
};

export type ConfiguredSlugField = {
  effectivelyLocalized: boolean;
  path: string[];
  source: string;
  slugLocalized: boolean;
};

export const getConfiguredSlugFields = (
  fields: SlugSchemaField[],
  parentPath: string[] = [],
  parentLocalized = false,
): ConfiguredSlugField[] => {
  const result: ConfiguredSlugField[] = [];

  for (const field of fields) {
    const effectivelyLocalized = parentLocalized || field.localized === true;
    const path = field.name ? [...parentPath, field.name] : parentPath;
    const custom = field.custom;

    if (custom?.isPayloadSlugField === true) {
      result.push({
        effectivelyLocalized: effectivelyLocalized || custom.slugLocalized === true,
        path,
        source: typeof custom.source === "string" ? custom.source : "",
        slugLocalized: custom.slugLocalized === true,
      });
    }

    if (field.type === "tabs") {
      for (const tab of field.tabs ?? []) {
        const namedTab = typeof tab.name === "string" && tab.name.length > 0;
        result.push(
          ...getConfiguredSlugFields(
            tab.fields,
            namedTab ? [...path, tab.name as string] : path,
            effectivelyLocalized || tab.localized === true,
          ),
        );
      }
      continue;
    }

    if (field.fields) {
      const nestedPath =
        field.type === "row" || field.type === "collapsible" || !field.name ? parentPath : path;
      result.push(...getConfiguredSlugFields(field.fields, nestedPath, effectivelyLocalized));
    }
  }

  return result;
};
