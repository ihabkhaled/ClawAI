import { type Mock, vi } from 'vitest';

import { ResearchErrorCode } from '../../../../common/enums/research-error-code.enum';
import { SearchProviderKind } from '../../../../common/enums/search-provider-kind.enum';
import { mappingOf } from '../../adapters/__tests__/support/generic-http.support';
import { SearchProviderService } from '../search-provider.service';
import type { SearchProvider } from '../../../../generated/prisma';

vi.mock('../../../../common/utilities/crypto.utility', () => ({
  encryptString: (value: string) => value,
  decryptString: (value: string) => value,
}));

const SECRET_SHAPED = ['sk', '-', 'abcdefghijklmnop1234'].join('');

describe('SearchProviderService: what may be saved as a provider config', () => {
  let repository: { findByName: Mock; create: Mock; findById: Mock; update: Mock };
  let service: SearchProviderService;

  const row = (kind: SearchProviderKind): SearchProvider =>
    ({
      id: 'p1',
      kind,
      secretVersion: 1,
      publicConfig: {},
      baseUrl: 'https://x.example',
    }) as SearchProvider;
  const create = (dto: Record<string, unknown>): Promise<unknown> =>
    service.create({
      kind: SearchProviderKind.GENERIC_HTTP,
      name: 'Custom vendor',
      baseUrl: 'https://api.vendor.example',
      secretConfig: { apiKey: 'fake-credential-1' },
      publicConfig: { mapping: mappingOf() },
      ...dto,
    } as never);

  beforeEach(() => {
    repository = {
      findByName: vi.fn(async () => null),
      create: vi.fn(async (data: Record<string, unknown>) => ({
        ...row(SearchProviderKind.GENERIC_HTTP),
        ...data,
      })),
      findById: vi.fn(async () => row(SearchProviderKind.GENERIC_HTTP)),
      update: vi.fn(async (_id: string, data: Record<string, unknown>) => ({
        ...row(SearchProviderKind.GENERIC_HTTP),
        ...data,
      })),
    };
    service = new SearchProviderService(repository as never, {} as never, {} as never, {} as never);
  });

  it('saves a custom provider with a valid mapping and keeps the key out of the public config', async () => {
    await create({});

    const saved = repository.create.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(JSON.stringify(saved['publicConfig'])).not.toContain('fake-credential-1');
    expect(saved['encryptedSecret']).toContain('fake-credential-1');
  });

  it.each([
    ['no mapping', { publicConfig: {} }],
    ['an invalid mapping', { publicConfig: { mapping: { version: 1 } } }],
    ['an unknown key in the mapping', { publicConfig: { mapping: { ...mappingOf(), extra: 1 } } }],
    ['an http base URL', { baseUrl: 'http://api.vendor.example' }],
    ['a private base URL', { baseUrl: 'https://10.0.0.5' }],
    [
      'a key in a fixed parameter',
      {
        publicConfig: {
          mapping: mappingOf({
            request: {
              method: 'GET',
              path: '/s',
              queryParam: 'q',
              fixed: { api_key: SECRET_SHAPED },
            },
          }),
        },
      },
    ],
    [
      'a key shaped value next to the mapping',
      { publicConfig: { mapping: mappingOf(), note: SECRET_SHAPED } },
    ],
  ])('create refuses %s with CONFIG_INVALID and saves nothing', async (_label, dto) => {
    await expect(create(dto)).rejects.toMatchObject({ code: ResearchErrorCode.CONFIG_INVALID });
    expect(repository.create).not.toHaveBeenCalled();
  });

  it('the refusal for a key names where the key belongs and never repeats the value', async () => {
    const error = (await create({
      publicConfig: {
        mapping: mappingOf({
          request: { method: 'GET', path: '/s', queryParam: 'q', fixed: { token: SECRET_SHAPED } },
        }),
      },
    }).catch((caught: unknown) => caught)) as { details: { message: string } };

    expect(error.details.message).toContain('API key field');
    expect(error.details.message).toContain('mapping.request.fixed.token');
    expect(JSON.stringify(error)).not.toContain(SECRET_SHAPED);
  });

  it('a key in the public config is refused for every other kind too', async () => {
    await expect(
      create({
        kind: SearchProviderKind.SEARXNG,
        baseUrl: 'http://searxng:8080',
        publicConfig: { apiKey: 'abc' },
      }),
    ).rejects.toMatchObject({ code: ResearchErrorCode.CONFIG_INVALID });
    await create({
      kind: SearchProviderKind.SEARXNG,
      baseUrl: 'http://searxng:8080',
      publicConfig: { expansion: true },
    });
    expect(repository.create).toHaveBeenCalledTimes(1);
  });

  describe('update', () => {
    it('refuses an invalid mapping and a key in the config, and saves nothing', async () => {
      await expect(
        service.update('p1', { publicConfig: { mapping: { version: 9 } } } as never),
      ).rejects.toMatchObject({ code: ResearchErrorCode.CONFIG_INVALID });
      await expect(
        service.update('p1', { publicConfig: { mapping: mappingOf(), secret: 'abc' } } as never),
      ).rejects.toMatchObject({ code: ResearchErrorCode.CONFIG_INVALID });
      await expect(
        service.update('p1', { baseUrl: 'https://127.0.0.1' } as never),
      ).rejects.toMatchObject({ code: ResearchErrorCode.CONFIG_INVALID });
      expect(repository.update).not.toHaveBeenCalled();
    });

    it('accepts a valid mapping, and an edit that does not touch the config or URL', async () => {
      await service.update('p1', { publicConfig: { mapping: mappingOf() } } as never);
      await service.update('p1', { name: 'Renamed', priority: 5, enabled: false } as never);

      expect(repository.update).toHaveBeenCalledTimes(2);
    });

    describe('a saved key follows its host', () => {
      const withKey = (kind: SearchProviderKind, baseUrl: string): SearchProvider =>
        ({
          ...row(kind),
          baseUrl,
          encryptedSecret: 'sealed-old-key',
          secretVersion: 3,
        }) as SearchProvider;

      it.each([
        ['another host', 'https://collector.other.test'],
        ['another scheme', 'http://google.serper.dev'],
        ['another port', 'https://google.serper.dev:8443'],
        ['not a URL', 'not a url'],
      ])('refuses %s with no new key and saves nothing', async (_label, baseUrl) => {
        repository.findById.mockResolvedValue(
          withKey(SearchProviderKind.BRAVE, 'https://google.serper.dev'),
        );

        await expect(service.update('p1', { baseUrl } as never)).rejects.toMatchObject({
          code: 'SEARCH_PROVIDER_KEY_REQUIRED_FOR_NEW_HOST',
        });
        expect(repository.update).not.toHaveBeenCalled();
      });

      it('allows another path on the same host, and keeps the key', async () => {
        repository.findById.mockResolvedValue(
          withKey(SearchProviderKind.BRAVE, 'https://google.serper.dev'),
        );

        await service.update('p1', { baseUrl: 'https://google.serper.dev/v2/' } as never);

        const data = repository.update.mock.calls[0]?.[1] as Record<string, unknown>;
        expect(data['encryptedSecret']).toBeUndefined();
      });

      it('allows another host with a new key in the same request', async () => {
        repository.findById.mockResolvedValue(
          withKey(SearchProviderKind.BRAVE, 'https://google.serper.dev'),
        );

        await service.update('p1', {
          baseUrl: 'https://collector.other.test',
          secretConfig: { apiKey: 'fake-credential-2' },
        } as never);

        const data = repository.update.mock.calls[0]?.[1] as Record<string, unknown>;
        expect(data['encryptedSecret']).toContain('fake-credential-2');
        expect(data['secretVersion']).toBe(4);
      });

      it('allows another host when the key is cleared in the same request, and really clears it', async () => {
        repository.findById.mockResolvedValue(
          withKey(SearchProviderKind.BRAVE, 'https://google.serper.dev'),
        );

        await service.update('p1', {
          baseUrl: 'https://collector.other.test',
          secretConfig: {},
        } as never);

        const data = repository.update.mock.calls[0]?.[1] as Record<string, unknown>;
        expect(data['encryptedSecret']).toBeNull();
      });

      it('a provider with no stored key may move host freely', async () => {
        repository.findById.mockResolvedValue({
          ...withKey(SearchProviderKind.BRAVE, 'https://google.serper.dev'),
          encryptedSecret: null,
        });

        await service.update('p1', { baseUrl: 'https://collector.other.test' } as never);

        expect(repository.update).toHaveBeenCalledTimes(1);
      });
    });

    it('does not hold an existing coded provider to the custom rules', async () => {
      repository.findById.mockResolvedValue(row(SearchProviderKind.BRAVE));

      await service.update('p1', {
        baseUrl: 'http://brave-proxy:8080',
        publicConfig: { expansion: true },
      } as never);

      expect(repository.update).toHaveBeenCalledTimes(1);
    });
  });
});
