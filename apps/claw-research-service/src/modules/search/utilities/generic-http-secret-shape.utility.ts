import {
  GENERIC_SECRET_KEY_NAMES,
  GENERIC_SECRET_SCAN_MAX_DEPTH,
  GENERIC_SECRET_VALUE_PATTERNS,
} from '../constants/generic-http.constants';

/**
 * The first place in a provider's public config that looks like it holds a credential, as a dotted
 * path (never the value), or null. A credential belongs in the encrypted key field: the public config
 * is returned to every user who can list providers. Two things count: a value shaped like a known key,
 * token or JWT anywhere, and a non-empty value under a property named like a credential. A tree
 * deeper than the scan limit is refused rather than skipped.
 */
export function findSecretShapedEntry(value: unknown, path = '', depth = 0): string | null {
  if (depth > GENERIC_SECRET_SCAN_MAX_DEPTH) {
    return path === '' ? 'config' : path;
  }
  if (typeof value === 'string') {
    return GENERIC_SECRET_VALUE_PATTERNS.some((pattern) => pattern.test(value.trim()))
      ? path
      : null;
  }
  if (Array.isArray(value)) {
    return firstOf(
      value.map((item, index) => [String(index), item] as const),
      path,
      depth,
    );
  }
  if (typeof value === 'object' && value !== null) {
    return firstOf(Object.entries(value), path, depth);
  }
  return null;
}

function firstOf(
  entries: ReadonlyArray<readonly [string, unknown]>,
  path: string,
  depth: number,
): string | null {
  for (const [key, item] of entries) {
    const here = path === '' ? key : `${path}.${key}`;
    if (
      GENERIC_SECRET_KEY_NAMES.has(key.toLowerCase().replaceAll(/[-_]/gu, '')) &&
      hasValue(item)
    ) {
      return here;
    }
    const found = findSecretShapedEntry(item, here, depth + 1);
    if (found !== null) {
      return found;
    }
  }
  return null;
}

function hasValue(item: unknown): boolean {
  return typeof item === 'string' ? item.trim().length > 0 : typeof item === 'number';
}
