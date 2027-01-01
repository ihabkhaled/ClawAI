import { type JsonValue } from '@prisma/orm-postgres/contract-types';

/** Deep-copies a plain value into the shape Prisma accepts for a Json column. */
export function toJsonValue(value: unknown): JsonValue {
  return JSON.parse(JSON.stringify(value)) as JsonValue;
}
