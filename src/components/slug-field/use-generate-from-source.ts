"use client";

import { useConfig, useDocumentInfo, useForm, useLocale } from "@payloadcms/ui";
import { useCallback } from "react";

import { generateSlugFromValue } from "../../fields/generate-slug.js";
import { SLUGIFY_ENDPOINT_PATH } from "../../server/slugify-endpoint.js";

type Args = {
  source: string;
  usesCustomSlugify: boolean;
  slugLocalized: boolean;
  fieldLocalized?: boolean;
  schemaPath?: string;
};

export type GenerationResult =
  | { status: "success"; slug: string }
  | { status: "empty" }
  | { status: "error" };

/** Returns a function that slugifies the current `source` value in the admin form. */
export const useGenerateFromSource = ({
  source,
  usesCustomSlugify,
  slugLocalized,
  fieldLocalized,
  schemaPath,
}: Args) => {
  const { getData, getDataByPath } = useForm();
  const { collectionSlug } = useDocumentInfo();
  const { code: localeCode } = useLocale();
  const {
    config: { routes, serverURL },
  } = useConfig();
  const isSlugLocalized = slugLocalized === true || fieldLocalized === true;

  return useCallback(
    async (signal?: AbortSignal): Promise<GenerationResult> => {
      try {
        const valueToSlugify = getDataByPath(source);

        if (usesCustomSlugify) {
          if (!collectionSlug || !schemaPath) {
            return { status: "empty" };
          }

          const response = await fetch(`${serverURL ?? ""}${routes.api}${SLUGIFY_ENDPOINT_PATH}`, {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              collection: collectionSlug,
              fieldPath: schemaPath,
              valueToSlugify,
              data: getData(),
              locale: localeCode,
              "fallback-locale": null,
            }),
            signal,
          });
          if (!response.ok) return { status: "error" };
          const { slug: result } = (await response.json()) as { slug?: unknown };

          return typeof result === "string" && result
            ? { status: "success", slug: result }
            : { status: "empty" };
        }

        const slug = generateSlugFromValue(valueToSlugify, {
          localized: isSlugLocalized,
          locale: localeCode,
        });
        return slug ? { status: "success", slug } : { status: "empty" };
      } catch {
        return signal?.aborted ? { status: "empty" } : { status: "error" };
      }
    },
    [
      source,
      collectionSlug,
      getData,
      getDataByPath,
      isSlugLocalized,
      localeCode,
      schemaPath,
      routes.api,
      serverURL,
      usesCustomSlugify,
    ],
  );
};
