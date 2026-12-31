import type { JsonValue } from '@prisma/orm-postgres/target/codec-types';

/** What a `jsonb` column reads back as. */
export type { JsonValue };
export type JsonObject = Extract<JsonValue, { readonly [key: string]: unknown }>;
export type JsonArray = Extract<JsonValue, readonly unknown[]>;
