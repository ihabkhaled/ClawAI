const NUL = '\u0000';

/**
 * PostgreSQL text and jsonb cannot hold a NUL character (0x00); a write that carries one fails with a database error. A
 * fetched PDF or page, a search provider's snippet or a decoded `&#0;` can put one anywhere, so repositories clean what
 * they write. Linear: no pattern, and the same string comes back when there is nothing to remove. A missing title (null)
 * stays null.
 */
export function withoutNul(text: string): string;
export function withoutNul(text: string | null): string | null;
export function withoutNul(text: string | null): string | null {
  if (text === null) {
    return null;
  }
  return text.includes(NUL) ? text.split(NUL).join('') : text;
}

/**
 * `withoutNul` over a whole write argument: strings and keys inside arrays and plain objects. Dates, big integers and
 * class instances (Prisma's `JsonNull`) are returned as they are, and so is anything with no NUL in it.
 */
export function withoutNulDeep<T>(value: T): T {
  return cleaned(value) as T;
}

function cleaned(value: unknown): unknown {
  if (typeof value === 'string') {
    return withoutNul(value);
  }
  if (Array.isArray(value)) {
    const items: readonly unknown[] = value;
    const next = items.map((item) => cleaned(item));
    return next.some((item, index) => item !== items.at(index)) ? next : value;
  }
  return isPlainObject(value) ? cleanedObject(value) : value;
}

function cleanedObject(value: Record<string, unknown>): Record<string, unknown> {
  let changed = false;
  const entries = Object.entries(value).map(([key, item]): [string, unknown] => {
    const nextKey = withoutNul(key);
    const nextItem = cleaned(item);
    changed ||= nextKey !== key || nextItem !== item;
    return [nextKey, nextItem];
  });
  return changed ? Object.fromEntries(entries) : value;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
