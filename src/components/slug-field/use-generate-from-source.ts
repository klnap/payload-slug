"use client";

import { toast, useConfig, useDocumentInfo, useForm, useLocale } from "@payloadcms/ui";
import { useCallback } from "react";

import { generateSlugFromValue } from "../../fields/generate-slug.js";
import {
  isSlugEffectivelyLocalized,
  type SlugSchemaField,
  validateSlugSourceLocalization,
} from "../../fields/validate-slug-source-localization.js";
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
  | { status: "cancelled" }
  | {
      status: "error";
      reason: "configuration" | "forbidden" | "invalid" | "network" | "server";
    };

export const reportGenerationFailure = (result: GenerationResult): void => {
  if (result.status !== "error") return;
  const message =
    result.reason === "configuration"
      ? "Slug configuration is invalid. Ensure its source field exists and is localized when required."
      : result.reason === "forbidden"
        ? "You cannot generate a slug with your current access. Ask an administrator to review your permissions."
        : result.reason === "invalid"
          ? "No valid slug could be generated. Check the source value and try again."
          : "Slug generation is unavailable. Your current slug was kept; try again shortly.";
  toast.error(message);
};

/** Returns a function that slugifies the current `source` value in the admin form. */
export const useGenerateFromSource = ({
  source,
  usesCustomSlugify,
  slugLocalized,
  fieldLocalized,
  schemaPath,
}: Args) => {
  const { getData, getDataByPath } = useForm();
  const { collectionSlug, globalSlug, id } = useDocumentInfo();
  const { code: localeCode } = useLocale();
  const { config: payloadConfig, getEntityConfig } = useConfig();
  const { routes, serverURL } = payloadConfig;
  const localizationEnabled = Boolean(payloadConfig.localization);

  return useCallback(
    async (signal?: AbortSignal): Promise<GenerationResult> => {
      const entityConfig = collectionSlug
        ? getEntityConfig({ collectionSlug })
        : globalSlug
          ? getEntityConfig({ globalSlug })
          : null;
      const schemaFields = (entityConfig?.fields ?? []) as SlugSchemaField[];
      // Admin schema paths are prefixed with the entity slug; the schema helpers expect field paths.
      const entitySlug = collectionSlug ?? globalSlug;
      const fieldSegments = (schemaPath ?? "").split(".");
      const slugPath = fieldSegments[0] === entitySlug ? fieldSegments.slice(1) : fieldSegments;
      const isSlugLocalized = isSlugEffectivelyLocalized(
        schemaFields,
        slugPath,
        slugLocalized === true || fieldLocalized === true,
      );
      const configurationError = validateSlugSourceLocalization({
        fields: schemaFields,
        localizationEnabled,
        slugLocalized,
        slugPath,
        source,
      });
      if (configurationError) return { status: "error", reason: "configuration" };

      let timedOut = false;
      let timeout: ReturnType<typeof setTimeout> | undefined;
      let controller: AbortController | undefined;
      let abortFromCaller: (() => void) | undefined;
      try {
        const valueToSlugify = getDataByPath(source);

        if (usesCustomSlugify) {
          if (!collectionSlug || !schemaPath) {
            return { status: "empty" };
          }

          controller = new AbortController();
          abortFromCaller = () => controller?.abort();
          if (signal?.aborted) return { status: "cancelled" };
          signal?.addEventListener("abort", abortFromCaller, { once: true });
          timeout = setTimeout(() => {
            timedOut = true;
            controller?.abort();
          }, 15_000);

          const response = await fetch(`${serverURL ?? ""}${routes.api}${SLUGIFY_ENDPOINT_PATH}`, {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              collection: collectionSlug,
              id,
              fieldPath: schemaPath,
              valueToSlugify,
              data: getData(),
              locale: localeCode,
              "fallback-locale": null,
            }),
            signal: controller.signal,
          });
          if (!response.ok) {
            return {
              status: "error",
              reason:
                response.status === 401 || response.status === 403
                  ? "forbidden"
                  : response.status === 400
                    ? "invalid"
                    : "server",
            };
          }
          let responseBody: unknown;
          try {
            responseBody = await response.json();
          } catch {
            return { status: "error", reason: "server" };
          }
          if (!responseBody || typeof responseBody !== "object" || Array.isArray(responseBody)) {
            return { status: "error", reason: "server" };
          }
          const result = (responseBody as { slug?: unknown }).slug;
          if (result !== undefined && typeof result !== "string") {
            return { status: "error", reason: "server" };
          }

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
        return signal?.aborted
          ? { status: "cancelled" }
          : { status: "error", reason: timedOut ? "server" : "network" };
      } finally {
        if (timeout !== undefined) clearTimeout(timeout);
        if (abortFromCaller) signal?.removeEventListener("abort", abortFromCaller);
      }
    },
    [
      source,
      collectionSlug,
      globalSlug,
      id,
      getData,
      getDataByPath,
      fieldLocalized,
      getEntityConfig,
      localeCode,
      localizationEnabled,
      schemaPath,
      routes.api,
      serverURL,
      slugLocalized,
      usesCustomSlugify,
    ],
  );
};
