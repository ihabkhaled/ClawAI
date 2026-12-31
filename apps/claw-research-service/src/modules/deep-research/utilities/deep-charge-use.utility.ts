import { ResearchChargeStatus } from '../../../generated/prisma';

/** What one call holds or has spent: a booked one at most its hold, a released one nothing. */
export function chargeUseOf(row: {
  status: ResearchChargeStatus;
  maxMicroUsd: bigint;
  costMicroUsd: bigint | null;
}): bigint {
  if (row.status === ResearchChargeStatus.RELEASED) {
    return 0n;
  }
  const cost = row.status === ResearchChargeStatus.SETTLED ? row.costMicroUsd : null;
  return cost !== null && cost < row.maxMicroUsd ? cost : row.maxMicroUsd;
}
