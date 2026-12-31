import type { JsonValue } from '@prisma/orm-postgres/contract-builder';

export type { JsonValue };

/** A JSON value a stage may store in a unit's input or result. No BigInt, Date or undefined. */
export type HighlightJsonValue =
  string | number | boolean | null | HighlightJsonValue[] | { [key: string]: HighlightJsonValue };

/** What a jsonb column is written with at the top level: `null` there is SQL NULL. */
export type InputJsonValue = Exclude<JsonValue, null>;

export type InputJsonObject = { readonly [key: string]: JsonValue };
