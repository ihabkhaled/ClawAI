export const PLAN_BIGINT_MONEY_COLUMNS = [
  'creditConnectorFreeBudgetMicroUsd',
  'creditConnectorFreeMaxModelOutputMicroUsd',
  'maxCostPerCallMicroUsd',
  'monthlyProviderCostCeilingMicroUsd',
] as const;

export const PLAN_DECIMAL_MONEY_COLUMNS = ['priceMonthly', 'priceYearly'] as const;
