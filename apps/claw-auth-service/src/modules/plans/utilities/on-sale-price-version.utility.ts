import { BillingIntervalKind } from '../../../generated/prisma';
import { type PrismaSession } from '../../../generated/prisma/client';

/** The monthly price version on sale for a plan now, which a new assignment is pinned to; `null` = no price. */
export async function onSalePriceVersionId(
  client: Pick<PrismaSession, 'orm'>,
  planId: string,
): Promise<string | null> {
  const price = await client.orm.public.PlanPriceVersion.where({
    activeKey: `${planId}:${BillingIntervalKind.MONTHLY}`,
  })
    .select('id')
    .first();
  return price?.id ?? null;
}
