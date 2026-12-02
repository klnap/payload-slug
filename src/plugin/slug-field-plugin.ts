import type { Config, Payload, Plugin } from "payload";
import { deepMergeSimple } from "payload/shared";
import {
  getConfiguredSlugFields,
  type SlugSchemaField,
  validateSlugSourceLocalization,
} from "../fields/validate-slug-source-localization.js";
import { englishSlugFieldTranslations } from "../i18n/translations.js";
import { slugifyEndpoint } from "../server/slugify-endpoint.js";

const validateEntity = ({
  entityName,
  fields,
  localizationEnabled,
}: {
  entityName: string;
  fields: SlugSchemaField[];
  localizationEnabled: boolean;
}): void => {
  const issues = getConfiguredSlugFields(fields).flatMap((slugField) => {
    const message = validateSlugSourceLocalization({
      fields,
      localizationEnabled,
      slugLocalized: slugField.effectivelyLocalized,
      slugPath: slugField.path,
      source: slugField.source,
    });
    return message ? [`${slugField.path.join(".")}: ${message}`] : [];
  });

  if (issues.length > 0) {
    throw new Error(
      `[payload-slug] Invalid slug configuration in ${entityName}: ${issues.join("; ")}`,
    );
  }
};

const hasRawLocalizedSlug = (config: Config): boolean => {
  const entities = [
    ...(config.collections ?? []).map(({ slug: name, fields }) => ({
      name: `collection "${name}"`,
      fields,
    })),
    ...(config.globals ?? []).map(({ slug: name, fields }) => ({
      name: `global "${name}"`,
      fields,
    })),
  ];

  return entities.some(({ fields }) =>
    getConfiguredSlugFields(fields as SlugSchemaField[]).some(
      (field) => field.effectivelyLocalized,
    ),
  );
};

const validateSanitizedPayload = (payload: Payload, rawLocalizationRequired: boolean): void => {
  const { config } = payload;
  const localizationEnabled = Boolean(config.localization);
  if (rawLocalizationRequired && !localizationEnabled) {
    throw new Error(
      "[payload-slug] A localized slug requires Payload localization to be configured.",
    );
  }

  for (const collection of config.collections) {
    validateEntity({
      entityName: `collection "${collection.slug}"`,
      fields: collection.fields as SlugSchemaField[],
      localizationEnabled,
    });
  }
  for (const global of config.globals) {
    validateEntity({
      entityName: `global "${global.slug}"`,
      fields: global.fields as SlugSchemaField[],
      localizationEnabled,
    });
  }
};

/** Registers English admin strings, host overrides win, and the slugify endpoint for the admin preview. */
export function slug(): Plugin {
  return (incoming: Config): Config => {
    const rawLocalizationRequired = hasRawLocalizedSlug(incoming);
    const onInit = incoming.onInit;
    const i18n = {
      ...incoming.i18n,
      translations: deepMergeSimple(
        englishSlugFieldTranslations,
        incoming.i18n?.translations ?? {},
      ),
    };

    return {
      ...incoming,
      endpoints: [...(incoming.endpoints ?? []), slugifyEndpoint],
      i18n,
      onInit: async (payload) => {
        validateSanitizedPayload(payload, rawLocalizationRequired);
        await onInit?.(payload);
      },
    };
  };
}
