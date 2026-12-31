import { type BigNumber } from '@prisma/orm-postgres/runtime';

/** The plan money columns as DTOs carry them. */
export type PlanMoneyNumbers = {
  priceMonthly?: number | null;
  priceYearly?: number | null;
  creditConnectorFreeBudgetMicroUsd?: number | null;
  creditConnectorFreeMaxModelOutputMicroUsd?: number | null;
  maxCostPerCallMicroUsd?: number | null;
  monthlyProviderCostCeilingMicroUsd?: number | null;
};

/** The same columns as the client writes them. */
export type PlanMoneyColumns = {
  priceMonthly?: BigNumber | null;
  priceYearly?: BigNumber | null;
  creditConnectorFreeBudgetMicroUsd?: bigint | null;
  creditConnectorFreeMaxModelOutputMicroUsd?: bigint | null;
  maxCostPerCallMicroUsd?: bigint | null;
  monthlyProviderCostCeilingMicroUsd?: bigint | null;
};
