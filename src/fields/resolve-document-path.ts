/**
 * Resolves an absolute document field path from the root of `data`.
 * `source` is always document-absolute, not relative to slug placement.
 */
export const resolveDocumentPath = (
  data: Record<string, unknown> | null | undefined,
  fieldPath: string,
): unknown => {
  if (!data || !fieldPath) return undefined;

  const segments = fieldPath.split(".").filter(Boolean);
  let current: unknown = data;

  for (const segment of segments) {
    if (current == null || typeof current !== "object" || Array.isArray(current)) {
      return undefined;
    }
    current = (current as Record<string, unknown>)[segment];
  }

  return current;
};

export const documentPathIsPresent = (
  data: Record<string, unknown> | null | undefined,
  fieldPath: string,
): boolean => {
  if (!data || !fieldPath) return false;

  const segments = fieldPath.split(".").filter(Boolean);
  let current: unknown = data;

  for (const segment of segments) {
    if (current == null || typeof current !== "object" || Array.isArray(current)) return false;
    if (!Object.hasOwn(current, segment)) return false;
    current = (current as Record<string, unknown>)[segment];
  }

  return true;
};
