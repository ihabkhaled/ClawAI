import { CheckoutSessionStatus } from '@claw/shared-types';

// Another path (webhook, browser return, reconciliation) can finish a session between a read and a
// write. No status write may take a session out of COMPLETED: that would refund a bought plan.
export const NOT_COMPLETED = { not: CheckoutSessionStatus.COMPLETED };
