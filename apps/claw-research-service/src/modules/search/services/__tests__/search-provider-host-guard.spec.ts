import { beforeEach, describe, expect, it } from 'vitest';

import { FAKE_KEY, type Harness, searchProviderHarness } from './support/search-provider-harness';
import { SearchProviderService } from '../search-provider.service';

const ACTOR = 'admin-1';

let h: Harness;
const templateId = (slug: string): string =>
  String(h.prisma.templates.rows.find((candidate) => candidate['slug'] === slug)?.['id']);

beforeEach(async () => {
  h = searchProviderHarness();
  await h.seed.seed();
});

describe('an override address on a template that is not the custom one', () => {
  const make = (baseUrl: string) =>
    h.templateService.createProvider(
      {
        templateId: templateId('serpent-web'),
        name: 'Guarded',
        apiKey: FAKE_KEY,
        engineId: 'google',
        overrides: { baseUrl },
      },
      ACTOR,
    );

  it.each([
    'http://apiserpent.com',
    'https://169.254.169.254/latest',
    'https://localhost:9000',
    'https://10.0.0.5',
    'https://other.example',
    'https://user:pass@apiserpent.com',
  ])('refuses %s', async (address) => {
    await expect(make(address)).rejects.toMatchObject({ code: 'CONFIG_INVALID' });
    expect(h.prisma.providers.rows.some((row) => row['name'] === 'Guarded')).toBe(false);
  });

  it('accepts the template host over https', async () => {
    const reply = await make('https://apiserpent.com');
    expect(reply.baseUrl).toBe('https://apiserpent.com');
  });

  it('still lets the custom template point at another public https host, but never a private one', async () => {
    const custom = (baseUrl: string) =>
      h.templateService.createProvider(
        {
          templateId: templateId('custom-blank'),
          name: 'My vendor',
          apiKey: FAKE_KEY,
          overrides: { baseUrl },
        },
        ACTOR,
      );
    await expect(custom('https://169.254.169.254')).rejects.toMatchObject({
      code: 'CONFIG_INVALID',
    });
    await expect(custom('http://other.example')).rejects.toMatchObject({ code: 'CONFIG_INVALID' });
  });
});

describe('the vendor key goes only to rows on the vendor host', () => {
  it('skips a row whose address was moved elsewhere and says how many', async () => {
    const moved = h.prisma.providers.rows.find((row) => row['name'] === 'Serpent Bing');
    Object.assign(moved ?? {}, { baseUrl: 'https://elsewhere.example' });

    const result = await h.lifecycle.setVendorKey({ vendor: 'serpent', apiKey: FAKE_KEY }, ACTOR);

    expect(result.skipped).toBe(1);
    expect(moved?.['encryptedSecret']).toBeNull();
    const google = h.prisma.providers.rows.find((row) => row['name'] === 'Serpent Google');
    expect(google?.['encryptedSecret']).not.toBeNull();
  });
});

describe('the chat picker hides job-only rows', () => {
  it('leaves out deep-research-only rows and paid actor kinds', async () => {
    const rows = [
      { id: 'a', name: 'Plain', kind: 'GENERIC_HTTP', deepResearchOnly: false },
      { id: 'b', name: 'Deep only', kind: 'GENERIC_HTTP', deepResearchOnly: true },
      { id: 'c', name: 'Actor', kind: 'ACTOR_RUN', deepResearchOnly: false },
    ];
    const service = new SearchProviderService(
      { findEnabled: async () => rows } as never,
      {} as never,
      {} as never,
      {} as never,
    );

    expect((await service.choices()).map((choice) => choice.name)).toEqual(['Plain']);
  });
});
