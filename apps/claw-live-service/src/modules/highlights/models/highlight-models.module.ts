import { Global, Module } from '@nestjs/common';
import { EntitlementsAdapter } from '@claw/shared-entitlements';

import { AppConfig } from '../../../app/config/app.config';
import { HIGHLIGHT_MODEL_GATEWAY_PORT } from '../contracts/constants/highlight-tokens.constants';
import { HighlightChatGenerateClient } from './clients/highlight-chat-generate.client';
import { HighlightModelCatalogClient } from './clients/highlight-model-catalog.client';
import { HighlightPlatformModelClient } from './clients/highlight-platform-model.client';
import { HIGHLIGHT_ENTITLEMENTS_ADAPTER } from './constants/highlight-models-tokens.constants';
import { HighlightModelAdmissionManager } from './managers/highlight-model-admission.manager';
import { HighlightPickedCallManager } from './managers/highlight-picked-call.manager';
import { HighlightPlatformCallManager } from './managers/highlight-platform-call.manager';
import { HighlightPlatformPickManager } from './managers/highlight-platform-pick.manager';
import { HighlightModelCallRepository } from './repositories/highlight-model-call.repository';
import { HighlightModelGatewayService } from './services/highlight-model-gateway.service';
import { HighlightPlatformBudgetService } from './services/highlight-platform-budget.service';

/**
 * Highlight Studio model calls: platform chains (platform-paid), the user's picks with a durable
 * record per request id (through chat-service as HIGHLIGHT_MODELS for a paid job, with the
 * platform's own key for a Free one), and pick admission. Provides and exports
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
    HighlightPickedCallManager,
    HighlightPlatformPickManager,
    HighlightPlatformBudgetService,
    HighlightPlatformCallManager,
    HighlightModelGatewayService,
    { provide: HIGHLIGHT_MODEL_GATEWAY_PORT, useExisting: HighlightModelGatewayService },
  ],
  exports: [HIGHLIGHT_MODEL_GATEWAY_PORT],
})
export class HighlightModelsModule {}
