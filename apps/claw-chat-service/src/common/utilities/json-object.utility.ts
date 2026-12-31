import type { JsonObject, JsonValue } from '../types/database-json.types';

/** `Array.isArray` alone does not narrow a readonly JSON array away. */
export function isJsonObject(value: JsonValue | undefined): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
