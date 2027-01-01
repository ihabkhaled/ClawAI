import { BigNumber } from '@prisma/orm-postgres/runtime';

import type { AsDecimal, WithDecimals } from '../types/database-decimal.types';

/**
 * A plain number as a Decimal column takes it. `null`, `undefined` and a value that is already a
 * decimal pass through, so "not given" and "clear it" keep their meaning. The column's scale does
 * the rounding.
 */
export function toDecimal<Value>(value: Value): AsDecimal<Value> {
  const isPlain = typeof value === 'number' || typeof value === 'string';
  return (isPlain ? new BigNumber(value) : value) as AsDecimal<Value>;
}

export function withDecimals<Row extends object, Field extends keyof Row>(
  row: Row,
  fields: readonly Field[],
): WithDecimals<Row, Field> {
  const decimals = new Set<string>(fields.map(String));
  return Object.fromEntries(
    Object.entries(row).map(([key, value]) => [
      key,
      decimals.has(key) ? toDecimal<unknown>(value) : value,
    ]),
  ) as WithDecimals<Row, Field>;
}
