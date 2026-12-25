import { BillingErrorCode, CheckoutSessionStatus } from '@claw/shared-types';
import { HttpStatus } from '@nestjs/common';

import { BillingException } from '../../../common/errors';
import { type Prisma } from '../../../generated/prisma';

// The FIRST write of every activation transaction. Two activations of one session queue on this
// row; the second finds it COMPLETED and rolls back, so one payment is applied exactly once.
export async function claimSessionCompletion(
  tx: Prisma.TransactionClient,
  checkoutSessionId: string,
): Promise<void> {
  const claimed = await tx.checkoutSession.updateMany({
    where: { id: checkoutSessionId, status: { not: CheckoutSessionStatus.COMPLETED } },
    data: {
      status: CheckoutSessionStatus.COMPLETED,
      verifiedAt: new Date(),
      completedAt: new Date(),
    },
  });
  if (claimed.count === 0) {
    throw new BillingException(BillingErrorCode.SUBSCRIPTION_CHANGE_CONFLICT, HttpStatus.CONFLICT);
  }
}
