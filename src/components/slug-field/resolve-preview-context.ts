import {
  isSlugEffectivelyLocalized,
  type SlugSchemaField,
  validateSlugSourceLocalization,
} from "../../fields/validate-slug-source-localization.js";

/**
 * Decides, from the Admin's entity config, whether a preview is valid and whether it uses
 * locale-aware rules. Admin schema paths are prefixed with the collection or global slug; the
 * schema helpers expect plain field paths.
 */
export const resolvePreviewContext = ({
  entitySlug,
  fieldLocalized,
  fields,
  localizationEnabled,
  schemaPath,
  slugLocalized,
  source,
}: {
  entitySlug?: string;
  fieldLocalized?: boolean;
  fields: SlugSchemaField[];
  localizationEnabled: boolean;
  schemaPath?: string;
  slugLocalized: boolean;
  source: string;
}): { configurationError?: string; isSlugLocalized: boolean } => {
  const segments = (schemaPath ?? "").split(".");
  const slugPath = segments[0] === entitySlug ? segments.slice(1) : segments;
  return {
    configurationError: validateSlugSourceLocalization({
      fields,
      localizationEnabled,
      slugLocalized,
      slugPath,
      source,
    }),
    isSlugLocalized: isSlugEffectivelyLocalized(
      fields,
      slugPath,
      slugLocalized === true || fieldLocalized === true,
    ),
  };
};
