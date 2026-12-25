import { Injectable } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import { HttpMethod, SubscriptionStatus } from '@claw/shared-types';
import { httpRequest } from '@claw/shared-utilities';

import { AppConfig } from '../../../app/config/app.config';
import { buildInterServiceAuthHeader } from '../../../common/utilities';
import { authSettingsRegistry } from '../../tunable-settings/settings/auth.settings';
import { PAYMENT_SUBSCRIPTION_PATH_PREFIX } from '../constants/price-change-notice.constants';
import { subscriptionRenewalSchema } from '../schemas/subscription-renewal.schema';
import type { PaidTerm } from '../types/price-change-notice.types';

/**
 * The term a customer will have to buy again. Only payment-service knows it: the paid end (without grace), the
 * length bought, and whether it was cancelled (a resume is not reported at all), so it is asked at send time.
 */
@Injectable()
export class SubscriptionRenewalClient {
  constructor(private readonly settings: CachedSettingsReader) {}

  /** `null` = no term to tell about. Throws when payment-service gave no usable answer: ask again later. */
  async findTerm(subscriptionId: string, userId: string): Promise<PaidTerm | null> {
    const response = await httpRequest<unknown>({
      url: `${AppConfig.get().PAYMENT_SERVICE_URL}${PAYMENT_SUBSCRIPTION_PATH_PREFIX}/${encodeURIComponent(subscriptionId)}/status`,
      method: HttpMethod.GET,
      headers: { Authorization: buildInterServiceAuthHeader() },
      timeoutMs: this.settings.get(authSettingsRegistry.settings.paymentEntitlementTimeoutMs),
    });
    const parsed = subscriptionRenewalSchema.safeParse(response.data);
    if (!response.ok || !parsed.success) {
      throw new Error(`unusable answer, status=${String(response.status)}`);
    }
    const term = parsed.data;
    const endsByItself =
      term.subscriptionId === subscriptionId &&
      term.userId === userId &&
      term.status === SubscriptionStatus.ACTIVE &&
      !term.cancelAtPeriodEnd &&
      !term.gatewayRenews;
    return endsByItself
      ? { interval: term.billingInterval, endsAt: new Date(term.currentPeriodEnd) }
      : null;
  }
}
