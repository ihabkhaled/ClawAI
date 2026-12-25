import { Module } from '@nestjs/common';

import { TunableSettingsModule } from '../tunable-settings/tunable-settings.module';
import { VendorCoreModule } from '../vendor-read/vendor-core.module';
import { ActorRunAdapter } from './adapters/actor-run.adapter';
import { BraveAdapter } from './adapters/brave.adapter';
import { ExaAdapter } from './adapters/exa.adapter';
import { FirecrawlAdapter } from './adapters/firecrawl.adapter';
import { GenericHttpAdapter } from './adapters/generic-http.adapter';
import { OllamaWebSearchAdapter } from './adapters/ollama-web.adapter';
import { SearchAdapterFactory } from './adapters/search-adapter.factory';
import { SearxngAdapter } from './adapters/searxng.adapter';
import { SerpApiAdapter } from './adapters/serpapi.adapter';
import { TavilyAdapter } from './adapters/tavily.adapter';
import { OllamaConnectorKeyClient } from './clients/ollama-connector-key.client';
import { SearchProviderAdminController } from './controllers/search-provider-admin.controller';
import { SearchController } from './controllers/search.controller';
import { SearchProviderController } from './controllers/search-provider.controller';
import { SearchProviderTemplateRepository } from './repositories/search-provider-template.repository';
import { SearchProviderRepository } from './repositories/search-provider.repository';
import { SearchRunRepository } from './repositories/search-run.repository';
import { SearchExecutionService } from './services/search-execution.service';
import { SearchProviderAuditService } from './services/search-provider-audit.service';
import { SearchProviderBootstrapService } from './services/search-provider-bootstrap.service';
import { SearchProviderCorrectionService } from './services/search-provider-correction.service';
import { SearchProviderCreditRecheckService } from './services/search-provider-credit-recheck.service';
import { SearchProviderCreditService } from './services/search-provider-credit.service';
import { SearchProviderHealthService } from './services/search-provider-health.service';
import { SearchProviderLifecycleService } from './services/search-provider-lifecycle.service';
import { SearchProviderSeedService } from './services/search-provider-seed.service';
import { SearchProviderTemplateService } from './services/search-provider-template.service';
import { SearchProviderService } from './services/search-provider.service';
import { SearchResultCacheService } from './services/search-result-cache.service';
import { SerpApiDailyBudgetService } from './services/serpapi-daily-budget.service';

@Module({
  imports: [TunableSettingsModule, VendorCoreModule],
  controllers: [SearchProviderController, SearchProviderAdminController, SearchController],
  providers: [
    SearchProviderRepository,
    SearchRunRepository,
    SearchProviderBootstrapService,
    SearchProviderTemplateRepository,
    SearchProviderAuditService,
    SearchProviderCorrectionService,
    SearchProviderCreditService,
    SearchProviderCreditRecheckService,
    SearchProviderLifecycleService,
    SearchProviderSeedService,
    SearchProviderTemplateService,
    SearchProviderService,
    OllamaConnectorKeyClient,
    SearchExecutionService,
    SearchProviderHealthService,
    SearchResultCacheService,
    SerpApiDailyBudgetService,
    SearchAdapterFactory,
    TavilyAdapter,
    OllamaWebSearchAdapter,
    SearxngAdapter,
    ExaAdapter,
    FirecrawlAdapter,
    BraveAdapter,
    SerpApiAdapter,
    GenericHttpAdapter,
    ActorRunAdapter,
  ],
  exports: [
    SearchProviderService,
    SearchExecutionService,
    SearchProviderRepository,
    SearchProviderHealthService,
    SearchProviderCreditService,
  ],
})
export class SearchModule {}
