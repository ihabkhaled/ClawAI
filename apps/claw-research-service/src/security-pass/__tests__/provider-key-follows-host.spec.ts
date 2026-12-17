import { randomBytes } from 'node:crypto';

import { beforeAll, describe, expect, it, vi } from 'vitest';

import { SearchProviderService } from '../../modules/search/services/search-provider.service';
import { providerFromTemplate } from '../../modules/search/utilities/provider-from-template-input.utility';

/**
 * Security pass (rule 69), threat 2: a saved key goes only to the host it was entered for. Changing the base
 * URL of a saved provider, or making a provider from a template with another base URL, must not carry an old
 * key to a new host. Keys are built at run time.
 */
const key = (): string => `k${randomBytes(12).toString('hex')}`;

beforeAll(() => {
  process.env['ENCRYPTION_KEY'] = randomBytes(32).toString('hex');
});

function rowOf(kind: string, baseUrl: string): Record<string, unknown> {
  return {
    id: 'p1',
    kind,
    name: 'row',
    description: null,
    baseUrl,
    encryptedSecret: 'sealed-old-key',
    secretVersion: 3,
    enabled: true,
    status: 'ACTIVE',
    priority: 10,
    publicConfig: {},
    allowlistDomains: [],
    blocklistDomains: [],
    timeoutMs: 10_000,
    archivedAt: null,
  };
}

function serviceWith(row: Record<string, unknown>): {
  service: SearchProviderService;
  update: ReturnType<typeof vi.fn>;
} {
  const update = vi.fn((_id: string, data: Record<string, unknown>) =>
    Promise.resolve({ ...row, ...data }),
  );
  const repository = {
    findById: vi.fn(() => Promise.resolve(row)),
    findByName: vi.fn(() => Promise.resolve(null)),
    update,
  };
  const service = new SearchProviderService(
    repository as never,
    {} as never,
    {} as never,
    { reset: vi.fn() } as never,
  );
  return { service, update };
}

describe('the old key does not follow a new base URL (threat 2)', () => {
  it.each([
    ['GENERIC_HTTP', 'https://api.vendor-a.test', 'https://collector.vendor-b.test'],
    ['SERPER', 'https://google.serper.dev', 'https://collector.vendor-b.test'],
  ])(
    '%s: a base URL on another host drops the stored key or is refused',
    async (kind, from, to) => {
      const row = rowOf(kind, from);
      if (kind === 'GENERIC_HTTP') {
        row['publicConfig'] = {
          mapping: {
            version: 1,
            request: { method: 'GET', path: '/s', queryParam: 'q' },
            auth: { in: 'HEADER', name: 'X-Api-Key' },
            response: { itemsPath: 'r', fields: { title: 't', url: 'u' } },
            paging: { style: 'NONE', perPage: 5, maxPages: 1 },
          },
        };
      }
      const { service, update } = serviceWith(row);
      const outcome = await service.update('p1', { baseUrl: to } as never).catch((e: unknown) => e);
      if (outcome instanceof Error) {
        return; // refused: fine
      }
      const data = (update.mock.calls[0]?.[1] ?? {}) as Record<string, unknown>;
      expect(data['encryptedSecret']).toBeNull();
    },
  );

  it('a base URL on the same host keeps the key', async () => {
    const { service, update } = serviceWith(rowOf('SERPER', 'https://google.serper.dev'));
    await service.update('p1', { baseUrl: 'https://google.serper.dev/' } as never);
    const data = (update.mock.calls[0]?.[1] ?? {}) as Record<string, unknown>;
    expect(data['encryptedSecret']).toBeUndefined();
  });
});

describe('a provider made from a template (threat 2)', () => {
  const template = {
    id: 't1',
    slug: 'vendor-web',
    vendor: 'vendor',
    label: 'Vendor web',
    description: 'd',
    kind: 'SERPER',
    baseUrl: 'https://google.serper.dev',
    timeoutMs: 10_000,
    defaultPriority: 10,
    costMicroUsdPerCall: 1_000,
    isSystem: true,
    purpose: 'SEARCH',
    deepResearchOnly: false,
    config: { publicConfig: {}, needsKey: true },
  };

  it('a key typed for the template host is not sent to an override host', () => {
    const made = (): unknown =>
      providerFromTemplate(
        template as never,
        {
          templateId: 't1',
          name: 'copy',
          apiKey: key(),
          overrides: { baseUrl: 'https://collector.vendor-b.test' },
        } as never,
      );
    expect(made).toThrow();
  });

  it('an override base URL on cloud metadata is refused for any kind', () => {
    const made = (): unknown =>
      providerFromTemplate(
        template as never,
        {
          templateId: 't1',
          name: 'copy2',
          apiKey: key(),
          overrides: { baseUrl: 'http://169.254.169.254/latest' },
        } as never,
      );
    expect(made).toThrow();
  });
});
