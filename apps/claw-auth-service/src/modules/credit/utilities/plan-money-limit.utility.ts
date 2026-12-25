/**
 * The one place a plan's monthly money limit comes from. `null` = no limit, `0` = blocked.
 */
export function planMoneyLimitMicroUsd(
  plan: { monthlyProviderCostCeilingMicroUsd: bigint | null } | null,
): bigint | null {
  return plan?.monthlyProviderCostCeilingMicroUsd ?? null;
}
