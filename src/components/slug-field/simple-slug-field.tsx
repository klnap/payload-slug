"use client";

import { FieldLabel, TextInput, useField, useFormFields } from "@payloadcms/ui";
import { type ChangeEvent, useEffect, useRef } from "react";
import { GenerateButton } from "./generate-button.js";
import { readFormFieldValue } from "./read-form-field-value.js";
import type { SlugFieldProps } from "./slug-field.js";
import { reportGenerationFailure, useGenerateFromSource } from "./use-generate-from-source.js";

import "../../styles/slug-field.css";

/**
 * Plain slug input. While it is empty (or still holds the value this component generated and the
 * editor has not typed), it follows `source`. A stored or typed slug is never overwritten.
 */
export const SimpleSlugField = ({
  source,
  usesCustomSlugify,
  slugLocalized,
  field,
  path,
  schemaPath,
}: SlugFieldProps) => {
  const slugPath = path || field.name;
  const { value, setValue, disabled, showError } = useField<string>({ path: slugPath });
  const generateFromSource = useGenerateFromSource({
    source,
    usesCustomSlugify,
    slugLocalized,
    fieldLocalized: field.localized,
    schemaPath,
  });
  const watchedSource = useFormFields(([fields]) =>
    readFormFieldValue(fields as Record<string, { value?: unknown }>, source),
  );

  const current = typeof value === "string" ? value : "";
  const lastGeneratedRef = useRef<string | null>(null);
  const lastGeneratedSourceRef = useRef<unknown>(undefined);
  const manuallyEditedRef = useRef(false);
  const generationRef = useRef(0);
  const activeRequestRef = useRef<AbortController | null>(null);
  const lastReportedErrorRef = useRef<string | null>(null);
  const formDisabled = disabled || field.admin?.readOnly === true;

  useEffect(() => {
    // Reading the subscribed value makes source changes trigger the effect and cancel stale work.
    void watchedSource;
    if (formDisabled || manuallyEditedRef.current) return;
    if (current !== "" && current !== lastGeneratedRef.current) return;
    if (
      current !== "" &&
      current === lastGeneratedRef.current &&
      Object.is(watchedSource, lastGeneratedSourceRef.current)
    ) {
      return;
    }

    let cancelled = false;
    const generationId = ++generationRef.current;
    activeRequestRef.current?.abort();
    const controller = new AbortController();
    activeRequestRef.current = controller;
    const timeout = window.setTimeout(async () => {
      const result = await generateFromSource(controller.signal);
      if (cancelled || generationId !== generationRef.current || result.status === "cancelled")
        return;
      if (result.status === "error") {
        if (lastReportedErrorRef.current !== result.reason) {
          lastReportedErrorRef.current = result.reason;
          reportGenerationFailure(result);
        }
        return;
      }
      lastReportedErrorRef.current = null;
      if (result.status !== "success") return;
      lastGeneratedSourceRef.current = watchedSource;
      if (result.slug === current) return;
      lastGeneratedRef.current = result.slug;
      setValue(result.slug);
    }, 150);

    return () => {
      cancelled = true;
      controller.abort();
      activeRequestRef.current?.abort();
      if (generationId === generationRef.current) generationRef.current += 1;
      window.clearTimeout(timeout);
    };
  }, [current, formDisabled, generateFromSource, setValue, watchedSource]);

  return (
    <TextInput
      AfterInput={
        formDisabled ? undefined : (
          <GenerateButton
            onGenerate={async () => {
              const generationId = ++generationRef.current;
              activeRequestRef.current?.abort();
              const controller = new AbortController();
              activeRequestRef.current = controller;
              const result = await generateFromSource(controller.signal);
              if (generationId !== generationRef.current || result.status === "cancelled") return;
              if (result.status === "error") {
                reportGenerationFailure(result);
                return;
              }
              if (result.status !== "success") return;
              lastReportedErrorRef.current = null;
              lastGeneratedRef.current = result.slug;
              lastGeneratedSourceRef.current = watchedSource;
              manuallyEditedRef.current = false;
              setValue(result.slug);
            }}
          />
        )
      }
      className="slug-field"
      Label={
        <FieldLabel
          label={field.label || field.name}
          localized={field.localized}
          path={slugPath}
          required={field.required}
        />
      }
      localized={field.localized}
      onChange={(event: ChangeEvent<HTMLInputElement>) => {
        generationRef.current += 1;
        activeRequestRef.current?.abort();
        manuallyEditedRef.current = true;
        setValue(event.target.value);
      }}
      path={slugPath}
      readOnly={formDisabled}
      required={field.required}
      showError={showError}
      value={current}
    />
  );
};
