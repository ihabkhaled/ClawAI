import { BigNumber } from '@prisma/orm-postgres/runtime';

import {
  PLAN_BIGINT_MONEY_COLUMNS,
  PLAN_DECIMAL_MONEY_COLUMNS,
} from '../constants/plan-money-columns.constants';
import { type PlanMoneyColumns, type PlanMoneyNumbers } from '../types/plan-money-columns.types';

/** The plan's money columns arrive as numbers; the client writes bigint and BigNumber only. */
export function toPlanMoneyColumns<T extends PlanMoneyNumbers>(
  input: T,
): Omit<T, keyof PlanMoneyNumbers> & PlanMoneyColumns {
  const columns: Record<string, unknown> = { ...input };
  for (const name of PLAN_BIGINT_MONEY_COLUMNS) {
    const { [name]: value } = input;
    if (typeof value === 'number') Object.assign(columns, { [name]: BigInt(value) });
  }
  for (const name of PLAN_DECIMAL_MONEY_COLUMNS) {
    const { [name]: value } = input;
    if (typeof value === 'number') Object.assign(columns, { [name]: new BigNumber(value) });
  }
  return columns as Omit<T, keyof PlanMoneyNumbers> & PlanMoneyColumns;
}
