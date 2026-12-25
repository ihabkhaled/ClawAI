import { type Prisma } from '../../../generated/prisma';

// True when the user's effective subscription is a DIFFERENT one: money returned on the old one
// says nothing about the plan they hold now.
export async function isReplacedSubscription(
  tx: Prisma.TransactionClient,
  userId: string,
  subscriptionId: string,
): Promise<boolean> {
  const holder = await tx.subscription.findUnique({ where: { uniqueActiveKey: userId } });
  return holder !== null && holder.id !== subscriptionId;
}
