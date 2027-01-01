import type { InputJsonValue } from '../types/database-json.types';

/**
 * Writes a JSON `null` (not SQL NULL): the jsonb codec serialises NaN as `null`, while a plain `null`
 * would leave the column empty.
 */
export const JSON_NULL: InputJsonValue = Number.NaN;
