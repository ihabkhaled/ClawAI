import { Module } from '@nestjs/common';
import { PaygMeter } from '@claw/shared-entitlements';

import { AppConfig } from '../../app/config/app.config';
import { AccessModule } from '../access/access.module';
import { HighlightAuthDebitClient } from '../highlights/billing/clients/highlight-auth-debit.client';
import { RealtimeModule } from '../realtime/realtime.module';
import { LiveStartGateManager } from './managers/live-start-gate.manager';
import { LiveBlockSettlementManager } from './managers/live-block-settlement.manager';
import { LiveFailedRunRefundManager } from './managers/live-failed-run-refund.manager';
import { LiveOwedCollectManager } from './managers/live-owed-collect.manager';
import { LiveOwedPricingManager } from './managers/live-owed-pricing.manager';
import { LivePaidBlockManager } from './managers/live-paid-block.manager';
import { LivePlanResolverManager } from './managers/live-plan-resolver.manager';
import { LiveBillingRepository } from './repositories/live-billing.repository';
import { LiveOwedChargeRepository } from './repositories/live-owed-charge.repository';
import { BillingService } from './services/billing.service';
import { LiveOwedCollectorService } from './services/live-owed-collector.service';

/**
 * Live usage billing. Provides its own PaygMeter (pointed at auth-service with
 * INTER_SERVICE_AUTH_TOKEN), so it does not depend on a global EntitlementsModule being
 * registered; the caller's plan comes from AccessModule. Its owed-charge collector also collects
 * the Highlight fixed charges auth did not confirm.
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
    LiveFailedRunRefundManager,
    LiveStartGateManager,
    HighlightAuthDebitClient,
    LiveOwedChargeRepository,
    LiveOwedPricingManager,
    LiveOwedCollectManager,
    LiveOwedCollectorService,
  ],
  exports: [BillingService, LiveStartGateManager, LiveFailedRunRefundManager],
})
export class BillingModule {}
