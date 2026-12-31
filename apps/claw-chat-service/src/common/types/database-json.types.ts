import type { JsonValue } from '@prisma/orm-postgres/contract-builder';

export type { JsonValue };

/** What a jsonb column is written with at the top level: `null` there is SQL NULL. */
export type InputJsonValue = Exclude<JsonValue, null>;

export type JsonObject = { readonly [key: string]: JsonValue };
