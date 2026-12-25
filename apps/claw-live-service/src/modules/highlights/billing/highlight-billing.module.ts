import { Global, Module } from '@nestjs/common';
import { PaygMeter } from '@claw/shared-entitlements';

import { AppConfig } from '../../../app/config/app.config';
import {
  HIGHLIGHT_CALL_PRICING_PORT,
  HIGHLIGHT_CHARGE_PORT,
  HIGHLIGHT_ESTIMATE_PORT,
  HIGHLIGHT_MODEL_SPEND_PORT,
  HIGHLIGHT_PLATFORM_CHARGE_PORT,
  HIGHLIGHT_SPLIT_CHARGE_PORT,
  HIGHLIGHT_START_GATE_PORT,
  HIGHLIGHT_WALLET_CHARGE_PORT,
} from '../contracts/constants/highlight-tokens.constants';
import { HighlightKeyedQueueService } from '../shared/services/highlight-keyed-queue.service';
import { HighlightAuthDebitClient } from './clients/highlight-auth-debit.client';
import { HighlightAuthRefundClient } from './clients/highlight-auth-refund.client';
import { HighlightModelRateClient } from './clients/highlight-model-rate.client';
import { HIGHLIGHT_PAYG_METER } from './constants/highlight-billing-tokens.constants';
import { HighlightFixedChargeManager } from './managers/highlight-fixed-charge.manager';
import { HighlightFixedHoldManager } from './managers/highlight-fixed-hold.manager';
import { HighlightStartGateManager } from './managers/highlight-start-gate.manager';
import { HighlightSpendRecoveryManager } from './managers/highlight-spend-recovery.manager';
import { HighlightSpendManager } from './managers/highlight-spend.manager';
import { HighlightSplitChargeManager } from './managers/highlight-split-charge.manager';
import { HighlightRefundRepository } from './repositories/highlight-refund.repository';
import { HighlightSpendRepository } from './repositories/highlight-spend.repository';
import { HighlightCallPricingService } from './services/highlight-call-pricing.service';
import { HighlightChargeService } from './services/highlight-charge.service';
import { HighlightEstimateService } from './services/highlight-estimate.service';
import { HighlightPlatformChargeService } from './services/highlight-platform-charge.service';
import { HighlightRefundService } from './services/highlight-refund.service';
import { HighlightSpendRecoveryService } from './services/highlight-spend-recovery.service';
import { HighlightWalletChargeService } from './services/highlight-wallet-charge.service';

/**
 * It also refunds jobs that delivered no clip (ADR-280).
 *
 * Highlight Studio money: fixed-price holds (HIGHLIGHT_STUDIO), persisted spend reservations against
 * the job's approved maximum, crash recovery and the estimate. Provides and exports
 * HIGHLIGHT_CHARGE_PORT and HIGHLIGHT_ESTIMATE_PORT, the two ports the models package uses and
 * HIGHLIGHT_SPLIT_CHARGE_PORT for the worker gateway. It runs in the API and `all` roles only: the
 * highlight worker has no auth credential and asks the gateway (ADR-237).
 * @Global, so no other module imports it.
 */
@Global()
@Module({
  providers: [
    {
      provide: HIGHLIGHT_PAYG_METER,
      useFactory: (): PaygMeter =>
        new PaygMeter({
          authServiceUrl: AppConfig.get().AUTH_SERVICE_URL,
          interServiceToken: AppConfig.get().INTER_SERVICE_AUTH_TOKEN,
        }),
    },
    HighlightSpendRepository,
    HighlightModelRateClient,
    HighlightAuthDebitClient,
    HighlightWalletChargeService,
    { provide: HIGHLIGHT_WALLET_CHARGE_PORT, useExisting: HighlightWalletChargeService },
    HighlightSpendRecoveryManager,
    HighlightSpendManager,
    HighlightFixedHoldManager,
    HighlightFixedChargeManager,
    HighlightChargeService,
    HighlightStartGateManager,
    { provide: HIGHLIGHT_START_GATE_PORT, useExisting: HighlightStartGateManager },
    HighlightPlatformChargeService,
    HighlightCallPricingService,
    HighlightEstimateService,
    HighlightSpendRecoveryService,
    HighlightRefundRepository,
    HighlightAuthRefundClient,
    HighlightRefundService,
    HighlightKeyedQueueService,
    HighlightSplitChargeManager,
    { provide: HIGHLIGHT_SPLIT_CHARGE_PORT, useExisting: HighlightSplitChargeManager },
    { provide: HIGHLIGHT_CHARGE_PORT, useExisting: HighlightChargeService },
    { provide: HIGHLIGHT_PLATFORM_CHARGE_PORT, useExisting: HighlightPlatformChargeService },
    { provide: HIGHLIGHT_MODEL_SPEND_PORT, useExisting: HighlightChargeService },
    { provide: HIGHLIGHT_CALL_PRICING_PORT, useExisting: HighlightCallPricingService },
    { provide: HIGHLIGHT_ESTIMATE_PORT, useExisting: HighlightEstimateService },
  ],
  exports: [
    HIGHLIGHT_CHARGE_PORT,
    HIGHLIGHT_ESTIMATE_PORT,
    HIGHLIGHT_MODEL_SPEND_PORT,
    HIGHLIGHT_PLATFORM_CHARGE_PORT,
    HIGHLIGHT_CALL_PRICING_PORT,
    HIGHLIGHT_SPLIT_CHARGE_PORT,
    HIGHLIGHT_WALLET_CHARGE_PORT,
    HIGHLIGHT_START_GATE_PORT,
    HIGHLIGHT_PAYG_METER,
  ],
})
export class HighlightBillingModule {}
