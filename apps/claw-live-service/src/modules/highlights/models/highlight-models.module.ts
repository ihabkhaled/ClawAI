import { Global, Module } from '@nestjs/common';
import { EntitlementsAdapter } from '@claw/shared-entitlements';

import { AppConfig } from '../../../app/config/app.config';
import { HIGHLIGHT_MODEL_GATEWAY_PORT } from '../contracts/constants/highlight-tokens.constants';
import { HighlightChatGenerateClient } from './clients/highlight-chat-generate.client';
import { HighlightModelCatalogClient } from './clients/highlight-model-catalog.client';
import { HighlightPlatformModelClient } from './clients/highlight-platform-model.client';
import { HIGHLIGHT_ENTITLEMENTS_ADAPTER } from './constants/highlight-models-tokens.constants';
import { HighlightAbsorbedCostManager } from './managers/highlight-absorbed-cost.manager';
import { HighlightModelAdmissionManager } from './managers/highlight-model-admission.manager';
import { HighlightPickCandidateManager } from './managers/highlight-pick-candidate.manager';
import { HighlightPickFallbackManager } from './managers/highlight-pick-fallback.manager';
import { HighlightPickSettlementManager } from './managers/highlight-pick-settlement.manager';
import { HighlightPickedCallManager } from './managers/highlight-picked-call.manager';
import { HighlightPlatformCallManager } from './managers/highlight-platform-call.manager';
import { HighlightPlatformPickManager } from './managers/highlight-platform-pick.manager';
import { HighlightModelCallRepository } from './repositories/highlight-model-call.repository';
import { HighlightPickReplacementRepository } from './repositories/highlight-pick-replacement.repository';
import { HighlightPlatformBudgetRepository } from './repositories/highlight-platform-budget.repository';
import { HighlightModelGatewayService } from './services/highlight-model-gateway.service';
import { HighlightPlatformBudgetService } from './services/highlight-platform-budget.service';

/**
 * Highlight Studio model calls: platform chains (platform-paid), the user's picks with a durable
 * record per request id (through chat-service as HIGHLIGHT_MODELS: billed to the user for a paid
 * job, `platformPaid` for a Free one), the two daily platform caps, and pick admission. Provides and exports
 * HIGHLIGHT_MODEL_GATEWAY_PORT; @Global, so no other module imports it. It injects the spend and
 * pricing ports of the billing module.
 */
@Global()
@Module({
  providers: [
    {
      provide: HIGHLIGHT_ENTITLEMENTS_ADAPTER,
      useFactory: (): EntitlementsAdapter =>
        new EntitlementsAdapter({
          authServiceUrl: AppConfig.get().AUTH_SERVICE_URL,
          serviceToken: AppConfig.get().INTER_SERVICE_AUTH_TOKEN,
        }),
    },
    HighlightChatGenerateClient,
    HighlightPlatformModelClient,
    HighlightModelCatalogClient,
    HighlightModelCallRepository,
    HighlightModelAdmissionManager,
    HighlightAbsorbedCostManager,
    HighlightPickSettlementManager,
    HighlightPickedCallManager,
    HighlightPickCandidateManager,
    HighlightPickFallbackManager,
    HighlightPickReplacementRepository,
    HighlightPlatformPickManager,
    HighlightPlatformBudgetRepository,
    HighlightPlatformBudgetService,
    HighlightPlatformCallManager,
    HighlightModelGatewayService,
    { provide: HIGHLIGHT_MODEL_GATEWAY_PORT, useExisting: HighlightModelGatewayService },
  ],
  // The adapter is shared with the token meter (tokens module): one client of auth-service.
  exports: [HIGHLIGHT_MODEL_GATEWAY_PORT, HIGHLIGHT_ENTITLEMENTS_ADAPTER],
})
export class HighlightModelsModule {}
