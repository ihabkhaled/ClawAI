import { describe, expect, it } from 'vitest';

import { SearchProviderKind } from '../../../../common/enums/search-provider-kind.enum';
import {
  isExpansionProvider,
  isGoogleProvider,
  narrowToExpansionProviders,
  withoutGoogleProviders,
} from '../expansion-provider.utility';
import type { SearchProvider } from '../../../../generated/prisma';
import type { ProviderSelection } from '../../types/search-provider-selection.types';

const row = (id: string, kind: SearchProviderKind, publicConfig: unknown = {}): SearchProvider =>
  ({ id, kind, publicConfig }) as unknown as SearchProvider;

describe('isGoogleProvider: a SERPAPI row is Google only on the Google engine', () => {
  it.each([
    ['no config at all', {}],
    ['unrelated keys', { googleMaxPages: 2, expansion: true }],
    ['engine google', { engine: 'google' }],
  ])('is Google with %s', (_name, config) => {
    expect(isGoogleProvider(row('a', SearchProviderKind.SERPAPI, config))).toBe(true);
  });

  it.each(['yandex', 'bing', 'naver', 'baidu', 'google_scholar', 'youtube', 'pinterest', ''])(
    'is not Google on engine %j',
    (engine) => {
      expect(isGoogleProvider(row('a', SearchProviderKind.SERPAPI, { engine }))).toBe(false);
    },
  );

  it('a null or non-object publicConfig on a SERPAPI row keeps the old answer (Google)', () => {
    expect(isGoogleProvider(row('a', SearchProviderKind.SERPAPI, null))).toBe(true);
    expect(isGoogleProvider(row('a', SearchProviderKind.SERPAPI, []))).toBe(true);
  });

  it('no other kind is Google, whatever its config says', () => {
    expect(isGoogleProvider(row('a', SearchProviderKind.BRAVE, { engine: 'google' }))).toBe(false);
  });
});

describe('selection helpers treat a non-Google SERPAPI row as ordinary', () => {
  const google = row('g', SearchProviderKind.SERPAPI);
  const yandex = row('y', SearchProviderKind.SERPAPI, { engine: 'yandex' });
  const searx = row('s', SearchProviderKind.SEARXNG);
  const selection = (candidates: SearchProvider[]): ProviderSelection =>
    ({ primary: candidates[0], candidates }) as unknown as ProviderSelection;

  it('a Google budget of 0 leaves only the Google row out', () => {
    const narrowed = withoutGoogleProviders(selection([google, yandex, searx]));

    expect(narrowed?.candidates.map((provider) => provider.id)).toEqual(['y', 's']);
  });

  it('a Google route to another row does not pull the Yandex row in or out', () => {
    const narrowed = narrowToExpansionProviders(selection([google, yandex, searx]), {
      providerId: null,
    });

    // Google is routed to nobody; Yandex follows the plain cost rule (SERPAPI is not an expansion kind).
    expect(narrowed?.candidates.map((provider) => provider.id)).toEqual(['s']);
    expect(isExpansionProvider(yandex)).toBe(false);
  });

  it('the operator can still opt a Yandex row into expansion', () => {
    const opted = row('y2', SearchProviderKind.SERPAPI, { engine: 'yandex', expansion: true });

    expect(
      narrowToExpansionProviders(selection([google, opted]), { providerId: null })?.candidates,
    ).toEqual([opted]);
  });
});
