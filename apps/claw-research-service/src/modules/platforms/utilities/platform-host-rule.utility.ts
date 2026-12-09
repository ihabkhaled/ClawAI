const LABEL_CHARS = /^[a-z0-9-]{1,63}$/u;

/** True when `host` is `<exactly one label>.<apex>` (the apex itself and deeper names are false). */
export function isSingleLabelSubdomain(host: string, apex: string): boolean {
  const suffix = `.${apex}`;
  const normalized = host.toLowerCase();
  if (!normalized.endsWith(suffix)) {
    return false;
  }
  const label = normalized.slice(0, -suffix.length);
  return LABEL_CHARS.test(label) && !label.startsWith('-') && !label.endsWith('-');
}

/**
 * Whether `host` matches one entry of an adapter's host list: an exact host, or `*.apex` meaning exactly one
 * label in front of the apex.
 */
export function isHostAllowed(host: string, rules: readonly string[]): boolean {
  const normalized = host.toLowerCase();
  return rules.some((rule) => {
    const lower = rule.toLowerCase();
    return lower.startsWith('*.')
      ? isSingleLabelSubdomain(normalized, lower.slice(2))
      : lower === normalized;
  });
}
