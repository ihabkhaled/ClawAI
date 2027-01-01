import { BillingErrorCode, CheckoutSessionStatus } from '@claw/shared-types';
import { HttpStatus } from '@nestjs/common';

import { BillingException } from '../../../common/errors';
import { type PrismaSession } from '../../../generated/prisma/client';

// The FIRST write of every activation transaction. Two activations of one session queue on this
// row; the second finds it COMPLETED and rolls back, so one payment is applied exactly once.
export async function claimSessionCompletion(
  tx: PrismaSession,
  checkoutSessionId: string,
): Promise<void> {
  const claimed = await tx.orm.public.CheckoutSession.where({ id: checkoutSessionId })
    .where((session) => session.status.neq(CheckoutSessionStatus.COMPLETED))
    .updateAndCount({
      status: CheckoutSessionStatus.COMPLETED,
      verifiedAt: new Date(),
      completedAt: new Date(),
    });
  if (claimed === 0) {
    throw new BillingException(BillingErrorCode.SUBSCRIPTION_CHANGE_CONFLICT, HttpStatus.CONFLICT);
  }
}
