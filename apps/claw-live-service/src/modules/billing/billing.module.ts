import { Module } from '@nestjs/common';
import { PaygMeter } from '@claw/shared-entitlements';

import { AppConfig } from '../../app/config/app.config';
import { AccessModule } from '../access/access.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { LiveBlockSettlementManager } from './managers/live-block-settlement.manager';
import { LivePaidBlockManager } from './managers/live-paid-block.manager';
import { LivePlanResolverManager } from './managers/live-plan-resolver.manager';
import { LiveBillingRepository } from './repositories/live-billing.repository';
import { BillingService } from './services/billing.service';

/**
 * Live usage billing. Provides its own PaygMeter (pointed at auth-service with
 * INTER_SERVICE_AUTH_TOKEN), so it does not depend on a global EntitlementsModule being
 * registered; the caller's plan comes from AccessModule.
 */
@Module({
  imports: [AccessModule, RealtimeModule],
  providers: [
    {
      provide: PaygMeter,
      useFactory: (): PaygMeter =>
        new PaygMeter({
          authServiceUrl: AppConfig.get().AUTH_SERVICE_URL,
          interServiceToken: AppConfig.get().INTER_SERVICE_AUTH_TOKEN,
        }),
    },
    LiveBillingRepository,
    LivePlanResolverManager,
    LivePaidBlockManager,
    LiveBlockSettlementManager,
    BillingService,
  ],
  exports: [BillingService],
})
export class BillingModule {}
