import { SearchProviderKind } from '../../../../common/enums/search-provider-kind.enum';
import { assertSerpApiEngineConfig } from '../serpapi-engine-config-guard.utility';

describe('assertSerpApiEngineConfig', () => {
  it.each([
    [undefined],
    [{}],
    [{ engine: 'google' }],
    [{ engine: 'yandex', queryParam: 'text' }],
    [{ expansion: true }],
  ])('accepts %j', (config) => {
    expect(() => assertSerpApiEngineConfig(SearchProviderKind.SERPAPI, config)).not.toThrow();
  });

  it.each([
    [{ engine: 'ddg' }],
    [{ engine: 7 }],
    [{ engine: '' }],
    [{ engine: 'google&api_key=x' }],
    [{ queryParam: 'Q' }],
    [{ queryParam: 'q&x=1' }],
    [{ queryParam: 'api_key' }],
    [{ queryParam: 'engine' }],
    [{ queryParam: '' }],
    [{ queryParam: 5 }],
  ])('refuses %j on a SerpApi row', (config) => {
    expect(() => assertSerpApiEngineConfig(SearchProviderKind.SERPAPI, config)).toThrow();
  });

  it('does not look at other kinds', () => {
    expect(() =>
      assertSerpApiEngineConfig(SearchProviderKind.TAVILY, { engine: 'ddg' }),
    ).not.toThrow();
  });
});
