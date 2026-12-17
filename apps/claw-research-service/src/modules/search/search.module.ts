import { Module } from '@nestjs/common';

import { TunableSettingsModule } from '../tunable-settings/tunable-settings.module';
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
import { SearchController } from './controllers/search.controller';
import { SearchProviderController } from './controllers/search-provider.controller';
import { SearchProviderRepository } from './repositories/search-provider.repository';
import { SearchRunRepository } from './repositories/search-run.repository';
import { SearchExecutionService } from './services/search-execution.service';
import { SearchProviderBootstrapService } from './services/search-provider-bootstrap.service';
import { SearchProviderHealthService } from './services/search-provider-health.service';
import { SearchProviderService } from './services/search-provider.service';
import { SearchResultCacheService } from './services/search-result-cache.service';

@Module({
  imports: [TunableSettingsModule],
  controllers: [SearchProviderController, SearchController],
  providers: [
    SearchProviderRepository,
    SearchRunRepository,
    SearchProviderBootstrapService,
    SearchProviderService,
    OllamaConnectorKeyClient,
    SearchExecutionService,
    SearchProviderHealthService,
    SearchResultCacheService,
    SearchAdapterFactory,
    TavilyAdapter,
    OllamaWebSearchAdapter,
    SearxngAdapter,
    ExaAdapter,
    FirecrawlAdapter,
    BraveAdapter,
    SerpApiAdapter,
    GenericHttpAdapter,
  ],
  exports: [
    SearchProviderService,
    SearchExecutionService,
    SearchProviderRepository,
    SearchProviderHealthService,
  ],
})
export class SearchModule {}
