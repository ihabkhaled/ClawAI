import { Injectable, Logger } from '@nestjs/common';
import { BillingGateway } from '@claw/shared-types';

import { AppConfig } from '../../../app/config/app.config';
import { decryptGatewayToken } from '../../../common/utilities/token-vault.utility';
import { type Subscription } from '../../../generated/prisma';
import { PaypalAdapter } from '../../gateways/paypal/paypal.adapter';
import { ACCOUNT_DELETION_CANCEL_REASON } from '../constants/account-deletion.constants';
import { type GatewayCancelCounts } from '../types/account-deletion.types';

/**
 * Stops provider-side recurring billing for a deleted account, best effort. It must run BEFORE the
 * subscription is anonymised: the stored provider id is bound to the user id it was written with.
 * A failure is counted and logged (never the provider id), and does not stop the erasure.
 */
@Injectable()
export class GatewaySubscriptionCancelManager {
  private readonly logger = new Logger(GatewaySubscriptionCancelManager.name);

  constructor(private readonly paypal: PaypalAdapter) {}

  async cancelAll(subscriptions: Subscription[]): Promise<GatewayCancelCounts> {
    const counts: GatewayCancelCounts = { cancelled: 0, failed: 0, skipped: 0 };
    for (const subscription of subscriptions) {
      if (
        subscription.gateway !== String(BillingGateway.PAYPAL) ||
        subscription.encryptedGatewaySubscriptionId === null
      ) {
        counts.skipped += 1;
        continue;
      }
      try {
        const providerId = decryptGatewayToken(
          subscription.encryptedGatewaySubscriptionId,
          AppConfig.get().PAYMENT_TOKEN_ENCRYPTION_KEY,
          {
            userId: subscription.userId,
            gateway: subscription.gateway,
            paymentMethodId: subscription.id,
          },
        );
        await this.paypal.cancelSubscription(providerId, ACCOUNT_DELETION_CANCEL_REASON);
        counts.cancelled += 1;
      } catch {
        counts.failed += 1;
        this.logger.error(
          `cancelAll: subscription=${subscription.id} not cancelled at the gateway`,
        );
      }
    }
    return counts;
  }
}
