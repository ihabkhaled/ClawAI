import {
  ACTOR_INPUT_MAX_DEPTH,
  FORBIDDEN_CREDENTIAL_KEY_PATTERN,
} from '../constants/vendor-read.constants';

/**
 * The first property, at any depth, whose name asks for a login, a cookie, a session, a token or a private-profile
 * option, as a dotted path (never a value), or null. Vendor reads are for public content only (ADR-309 item 2), so
 * such a name is refused on save whatever its value is, even an empty one. A tree deeper than the limit is refused,
 * not skipped, and an own `__proto__` key is refused.
 */
export function findCredentialKey(value: unknown, path = '', depth = 0): string | null {
  if (depth > ACTOR_INPUT_MAX_DEPTH + 2) {
    return path === '' ? 'config' : path;
  }
  if (Array.isArray(value)) {
    for (const [index, item] of value.entries()) {
      const found = findCredentialKey(item, `${path}[${String(index)}]`, depth + 1);
      if (found !== null) {
        return found;
      }
    }
    return null;
  }
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  for (const key of Reflect.ownKeys(value)) {
    const here = path === '' ? String(key) : `${path}.${String(key)}`;
    if (
      typeof key !== 'string' ||
      key === '__proto__' ||
      FORBIDDEN_CREDENTIAL_KEY_PATTERN.test(key)
    ) {
      return here;
    }
    const found = findCredentialKey(Reflect.get(value, key) as unknown, here, depth + 1);
    if (found !== null) {
      return found;
    }
  }
  return null;
}
