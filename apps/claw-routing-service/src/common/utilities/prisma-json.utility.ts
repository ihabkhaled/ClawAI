import type { InputJsonValue } from '../types/database-json.types';

/**
 * Cast a JSON-serializable value to the type a JSON column takes.
 *
 * TypeScript cannot infer it for object literals carrying optional properties, so every call site
 * would otherwise need `value as unknown as InputJsonValue`, which the `banAsUnknownAsCast` lint
 * rule (correctly) bans.
 *
 * This helper localises the cast in one place. Callers must guarantee that the value is a plain
 * JSON-serializable structure (no Date, BigInt, Map, or class instances).
 */
export function toInputJson<T>(value: T): InputJsonValue {
  return value as InputJsonValue;
}
