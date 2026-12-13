import { Global, Module } from '@nestjs/common';

import { HighlightTranscriptionClient } from '../analysis/clients/highlight-transcription.client';
import { HighlightAnalysisRepository } from '../analysis/repositories/highlight-analysis.repository';
import { HIGHLIGHT_SOURCE_LINK_PORT } from '../contracts/constants/highlight-tokens.constants';
import { HighlightPlatformBudgetRepository } from '../models/repositories/highlight-platform-budget.repository';
import { HighlightPlatformBudgetService } from '../models/services/highlight-platform-budget.service';
import { HighlightKeyedQueueService } from '../shared/services/highlight-keyed-queue.service';
import { HighlightWorkerGatewayController } from './controllers/highlight-worker-gateway-internal.controller';
import { HighlightWorkerTokenGuard } from './guards/highlight-worker-token.guard';
import { HighlightGatewayChargeManager } from './managers/highlight-gateway-charge.manager';
import { HighlightGatewayEventManager } from './managers/highlight-gateway-event.manager';
import { HighlightGatewayLeaseManager } from './managers/highlight-gateway-lease.manager';
import { HighlightGatewayModelManager } from './managers/highlight-gateway-model.manager';
import { HighlightGatewayPriceManager } from './managers/highlight-gateway-price.manager';
import { HighlightGatewayRequestIdManager } from './managers/highlight-gateway-request-id.manager';
import { HighlightGatewaySourceFetchManager } from './managers/highlight-gateway-source-fetch.manager';
import { HighlightGatewaySourceManager } from './managers/highlight-gateway-source.manager';
import { HighlightGatewayRepository } from './repositories/highlight-gateway.repository';
import { HighlightWorkerRoleRepository } from './repositories/highlight-worker-role.repository';
import { HighlightLocalSourceLinkService } from './services/highlight-local-source-link.service';
import { HighlightGatewayCounterService } from './services/highlight-gateway-counter.service';
import { HighlightWorkerRoleService } from './services/highlight-worker-role.service';

/**
 * The API side of the highlight worker's isolation (ADR-237): the narrow gateway and the worker's
 * database role. Imported by the API root module (`api` and `all`) beside HighlightsModule, and
 * never by the worker's root module. It uses the billing, models, research, realtime and policy
 * ports those modules export globally. It is @Global only to provide HIGHLIGHT_SOURCE_LINK_PORT to the
 * stages when the engine runs in this process (`LIVE_ROLE=all`); the isolated worker gets its own provider
 * over the gateway (ADR-302).
 */
@Global()
@Module({
  controllers: [HighlightWorkerGatewayController],
  providers: [
    HighlightWorkerTokenGuard,
    HighlightKeyedQueueService,
    HighlightTranscriptionClient,
    HighlightAnalysisRepository,
    HighlightPlatformBudgetRepository,
    HighlightPlatformBudgetService,
    HighlightGatewayRepository,
    HighlightGatewayLeaseManager,
    HighlightGatewayPriceManager,
    HighlightGatewayRequestIdManager,
    HighlightGatewayChargeManager,
    HighlightGatewayModelManager,
    HighlightGatewaySourceManager,
    HighlightGatewaySourceFetchManager,
    HighlightLocalSourceLinkService,
    { provide: HIGHLIGHT_SOURCE_LINK_PORT, useExisting: HighlightLocalSourceLinkService },
    HighlightGatewayEventManager,
    HighlightGatewayCounterService,
    HighlightWorkerRoleRepository,
    HighlightWorkerRoleService,
  ],
  exports: [HIGHLIGHT_SOURCE_LINK_PORT],
})
export class HighlightGatewayModule {}
