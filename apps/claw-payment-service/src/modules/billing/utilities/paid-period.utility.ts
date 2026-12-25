import { type PaidPeriodFields } from '../types/subscription-lifecycle.types';

export function toPaidPeriodFields(row: {
  currentPeriodStart: Date;
  currentPeriodEnd: Date;
}): PaidPeriodFields {
  return {
    paidPeriodStart: row.currentPeriodStart.toISOString(),
    paidPeriodEnd: row.currentPeriodEnd.toISOString(),
  };
}
