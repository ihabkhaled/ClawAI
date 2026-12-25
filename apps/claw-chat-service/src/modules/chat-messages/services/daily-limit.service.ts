import { Injectable, Logger } from '@nestjs/common';
import {
  EntitlementsAdapter,
  EntitlementsRequestError,
  type UserEntitlements,
} from '@claw/shared-entitlements';
import { AppConfig } from '../../../app/config/app.config';
import { toEntitlementsException } from '../../../common/utilities/entitlements-error.utility';

@Injectable()
export class DailyLimitService {
  private readonly logger = new Logger(DailyLimitService.name);
  private readonly adapter = new EntitlementsAdapter({
    authServiceUrl: AppConfig.get().AUTH_SERVICE_URL,
    serviceToken: AppConfig.get().INTER_SERVICE_AUTH_TOKEN,
  });

  async resolve(userId: string): Promise<UserEntitlements> {
    try {
      return await this.entitlementsOf(userId);
    } catch (error: unknown) {
      this.logger.error(`Daily-limit entitlement lookup failed for user=${userId}`);
      throw toEntitlementsException(error);
    }
  }

  /**
   * A thread is a free row, so an ended trial that still has bought credit may open one. Auth says yes only while
   * credit is left and charging is on; every paid call in the thread is held separately.
   */
  private async entitlementsOf(userId: string): Promise<UserEntitlements> {
    try {
      return await this.adapter.getEntitlements(userId);
    } catch (error: unknown) {
      if (
        !(error instanceof EntitlementsRequestError) ||
        error.errorCode !== 'PLAN_TRIAL_EXPIRED'
      ) {
        throw error;
      }
      return this.adapter.getEntitlements(userId, { creditPays: true });
    }
  }
}
