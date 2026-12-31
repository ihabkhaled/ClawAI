import type { JsonValue } from '@prisma/orm-postgres/contract-builder';

/** A JSON column value that is written. A SQL NULL is passed as `null` beside it. */
export type InputJsonValue = Exclude<JsonValue, null>;
