import { GENERIC_FORBIDDEN_NAMES } from '../constants/generic-http.constants';

const ARRAY_INDEX = /^\d+$/u;

/**
 * The value at a dotted property path of a parsed reply, or undefined. The path only names properties:
 * nothing is evaluated, only own properties are read (so the prototype chain is never reached, and an array only by index) and the
 * three names that lead to it are refused again here whatever the schema said. An empty path is the
 * value itself.
 */
export function readGenericPath(value: unknown, path: string): unknown {
  if (path === '') {
    return value;
  }
  let current: unknown = value;
  for (const segment of path.split('.')) {
    if (
      GENERIC_FORBIDDEN_NAMES.has(segment) ||
      typeof current !== 'object' ||
      current === null ||
      !Object.hasOwn(current, segment) ||
      (Array.isArray(current) && !ARRAY_INDEX.test(segment))
    ) {
      return undefined;
    }
    current = Reflect.get(current, segment) as unknown;
  }
  return current;
}
