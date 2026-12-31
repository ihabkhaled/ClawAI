import {
  LONE_SURROGATE_PATTERN,
  NUL_BYTE,
  REPLACEMENT_CHARACTER,
} from '../constants/postgres-safe-text.constants';

// Postgres rejects a NUL byte in a text column with SQLSTATE 22021,
// "invalid byte sequence for encoding UTF8: 0x00". Prisma surfaces that as an
// unhandled PrismaClientKnownRequestError, so a single NUL anywhere in a chat
// message produced a bare 500 and killed the thread — the raw database error
// text reached the log, and the client got nothing it could act on.
//
// Any user or agent can hit this by pasting binary content or echoing a control
// character, so message text is normalised before it is ever persisted.
export function stripNulBytes(value: string): string {
  return value.includes(NUL_BYTE) ? value.split(NUL_BYTE).join('') : value;
}

/**
 * Drops NUL bytes from every text and key of a parsed request. A clean value is handed back as it is; a rebuilt
 * object takes its keys as own properties, so a `__proto__` key stays data.
 */
export function stripNulBytesDeep(value: unknown): unknown {
  if (typeof value === 'string') return stripNulBytes(value);
  if (Array.isArray(value)) {
    const items = value.map((item: unknown) => stripNulBytesDeep(item));
    return items.some((item, index) => item !== value.at(index)) ? items : value;
  }
  if (!isPlainObject(value)) return value;
  const entries = Object.entries(value);
  const safe = entries.map(([key, item]) => [stripNulBytes(key), stripNulBytesDeep(item)] as const);
  return safe.some(
    ([key, item], index) => key !== entries.at(index)?.[0] || item !== entries.at(index)?.[1],
  )
    ? Object.fromEntries(safe)
    : value;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

export function containsNulByte(value: string): boolean {
  return value.includes(NUL_BYTE);
}

// A Json column goes through JSON.stringify, which writes a lone UTF-16
// surrogate (a half emoji, e.g. a snippet cut at a fixed length) as a bare
// \udXXX escape. Postgres jsonb refuses it: "invalid input syntax for type
// json". NUL is refused too. Both are repaired so a scraped title or snippet
// can never make the whole answer unsavable.
export function toPostgresSafeText(value: string): string {
  return stripNulBytes(value.replace(LONE_SURROGATE_PATTERN, REPLACEMENT_CHARACTER));
}

export function toPostgresSafeJson<T>(value: T): T {
  if (typeof value === 'string') return toPostgresSafeText(value) as T;
  if (Array.isArray(value)) return value.map((item) => toPostgresSafeJson(item)) as T;
  if (value === null || typeof value !== 'object' || value instanceof Date) return value;
  const safe: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    safe[toPostgresSafeText(key)] = toPostgresSafeJson(item);
  }
  return safe as T;
}
