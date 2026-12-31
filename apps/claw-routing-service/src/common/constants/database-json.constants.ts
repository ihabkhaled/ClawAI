import type { InputJsonValue } from '../types/database-json.types';

/**
 * A JSON `null` inside a jsonb column. Prisma 8 writes a plain `null` as SQL NULL, and a column that
 * stored JSON null before has to keep storing it; only a value that serialises to `null` does that.
 */
export const JSON_NULL = { toJSON: (): null => null } as unknown as InputJsonValue;
