import { SearchProviderKind } from '../../../../common/enums/search-provider-kind.enum';
import { BusinessException } from '../../../../common/errors/business.exception';
import { ActorRunAdapter } from '../actor-run.adapter';
import { BraveAdapter } from '../brave.adapter';
import { ExaAdapter } from '../exa.adapter';
import { FirecrawlAdapter } from '../firecrawl.adapter';
import { GenericHttpAdapter } from '../generic-http.adapter';
import { OllamaWebSearchAdapter } from '../ollama-web.adapter';
import { SearxngAdapter } from '../searxng.adapter';
import { SerpApiAdapter } from '../serpapi.adapter';
import { TavilyAdapter } from '../tavily.adapter';
import { SearchAdapterFactory } from '../search-adapter.factory';

describe('SearchAdapterFactory', () => {
  const tavily = new TavilyAdapter();
  const ollama = new OllamaWebSearchAdapter();
  const searxng = new SearxngAdapter();
  const exa = new ExaAdapter();
  const firecrawl = new FirecrawlAdapter();
  const brave = new BraveAdapter();
  const serpApi = new SerpApiAdapter();
  const genericHttp = new GenericHttpAdapter();
  const actorRun = new ActorRunAdapter({} as never, {} as never, {} as never);
  const factory = new SearchAdapterFactory(
    tavily,
    ollama,
    searxng,
    exa,
    firecrawl,
    brave,
    serpApi,
    genericHttp,
    actorRun,
  );

  it.each([
    [SearchProviderKind.TAVILY, tavily],
    [SearchProviderKind.OLLAMA_WEB, ollama],
    [SearchProviderKind.SEARXNG, searxng],
    [SearchProviderKind.EXA, exa],
    [SearchProviderKind.FIRECRAWL, firecrawl],
    [SearchProviderKind.BRAVE, brave],
    [SearchProviderKind.SERPAPI, serpApi],
    [SearchProviderKind.GENERIC_HTTP, genericHttp],
    [SearchProviderKind.ACTOR_RUN, actorRun],
  ])('returns the correct adapter for kind %s', (kind, expected) => {
    expect(factory.getAdapter(kind)).toBe(expected);
  });

  it('throws UNSUPPORTED_PROVIDER for unknown kinds', () => {
    expect.assertions(2);
    try {
      factory.getAdapter('NOT_A_REAL_KIND');
    } catch (error) {
      expect(error).toBeInstanceOf(BusinessException);
      expect((error as BusinessException).code).toBe('UNSUPPORTED_PROVIDER');
    }
  });
});
