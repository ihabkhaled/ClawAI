import { type PrismaSession } from '../../../generated/prisma/client';

// True when the user's effective subscription is a DIFFERENT one: money returned on the old one
// says nothing about the plan they hold now.
export async function isReplacedSubscription(
  tx: PrismaSession,
  userId: string,
  subscriptionId: string,
): Promise<boolean> {
  const holder = await tx.orm.public.Subscription.where({ uniqueActiveKey: userId }).first();
  return holder !== null && holder.id !== subscriptionId;
}
