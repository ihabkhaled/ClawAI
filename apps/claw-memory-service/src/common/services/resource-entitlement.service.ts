import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import {
  describeEntitlementsFailure,
  EntitlementsAdapter,
  findTrialRefusal,
  type UserEntitlements,
} from '@claw/shared-entitlements';
import { AppConfig } from '../../app/config/app.config';
import { ENTITLEMENTS_TIMEOUT_MS } from '../constants';
import { BusinessException } from '../errors';

@Injectable()
export class ResourceEntitlementService {
  private readonly logger = new Logger(ResourceEntitlementService.name);
  private readonly timeoutMs = ENTITLEMENTS_TIMEOUT_MS;
  private readonly adapter = new EntitlementsAdapter({
    authServiceUrl: AppConfig.get().AUTH_SERVICE_URL,
    serviceToken: AppConfig.get().INTER_SERVICE_AUTH_TOKEN,
    timeoutMs: ENTITLEMENTS_TIMEOUT_MS,
  });

  /** True only when auth says the trial is over. Unreadable answers false: extraction runs as before. */
  async isTrialOver(userId: string): Promise<boolean> {
    try {
      return (await findTrialRefusal(this.adapter, userId)) !== null;
    } catch (error: unknown) {
      this.logger.warn(
        `isTrialOver: unreadable for user=${userId} — ${describeEntitlementsFailure(error, this.timeoutMs)}`,
      );
      return false;
    }
  }

  async resolve(userId: string): Promise<UserEntitlements> {
    try {
      // Plan limits and feature gates, not AI spend: after a trial ends the
      // user keeps the plan they fall back to (Free includes memory).
      return await this.adapter.getEntitlements(userId, { enforceTrial: false });
    } catch (error: unknown) {
      // The reason used to be discarded here, which made an intermittent 503
      // impossible to tell apart from a timeout, a refused connection or a 500
      // upstream. Never swallow this again.
      this.logger.error(
        `resolve: entitlements unavailable for user=${userId} — ${describeEntitlementsFailure(
          error,
          this.timeoutMs,
        )}`,
      );
      throw new BusinessException(
        'Entitlements are temporarily unavailable',
        'ENTITLEMENTS_UNAVAILABLE',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
  }
}
