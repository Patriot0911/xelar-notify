const TEMPLATE_VAR_RE = /\$\{(\w+)\}/g;

/**
 * Replaces `${name}` placeholders in every string value of `value` (deeply); unknown names are left as-is.
 * Walks the structure instead of rewriting its JSON text, so substituted values (stream titles with quotes,
 * backslashes, newlines) can't break the payload. Object keys are not interpolated.
 */
export function interpolateTemplate<T>(
  value: T,
  vars: Record<string, string>,
): T {
  if (typeof value === 'string') {
    return value.replace(
      TEMPLATE_VAR_RE,
      (match, key: string) => vars[key] ?? match,
    ) as T;
  }
  if (Array.isArray(value)) {
    return value.map((item: unknown) => interpolateTemplate(item, vars)) as T;
  }
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        interpolateTemplate(item, vars),
      ]),
    ) as T;
  }
  return value;
}
