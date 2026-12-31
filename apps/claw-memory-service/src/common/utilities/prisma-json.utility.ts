import type { InputJsonValue, JsonValue } from '../types/database-json.types';

/**
 * Normalise a plain DTO into an InputJsonValue without resorting to
 * `as unknown as X` casts. Round-tripping through JSON guarantees the value
 * matches Prisma's contract (no Date / Function / BigInt / undefined).
 */
export function toPrismaJsonInput<T>(value: T): InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as InputJsonValue;
}

/**
 * Inverse — read a Prisma JsonValue back into a typed DTO. The caller is
 * trusted to know the shape (the value was written with toPrismaJsonInput).
 */
export function fromPrismaJsonValue<T>(value: JsonValue): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
