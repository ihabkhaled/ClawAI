import type { BigNumber } from '@prisma/orm-postgres/runtime';

export type AsDecimal<Value> = Value extends number | string ? BigNumber : Value;

/** A row whose listed columns are the database's decimals instead of plain numbers. */
export type WithDecimals<Row, Field extends keyof Row> = {
  [Key in keyof Row]: Key extends Field ? AsDecimal<Row[Key]> : Row[Key];
};
