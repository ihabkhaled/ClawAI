import { BillingIntervalKind, type Prisma } from '../../../generated/prisma';

/** The monthly price version on sale for a plan now, which a new assignment is pinned to; `null` = no price. */
export async function onSalePriceVersionId(
  client: Pick<Prisma.TransactionClient, 'planPriceVersion'>,
  planId: string,
): Promise<string | null> {
  const price = await client.planPriceVersion.findUnique({
    where: { activeKey: `${planId}:${BillingIntervalKind.MONTHLY}` },
    select: { id: true },
  });
  return price?.id ?? null;
}
