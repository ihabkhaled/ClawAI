import { type Mock, vi } from 'vitest';

import { ResearchErrorCode } from '../../../../common/enums/research-error-code.enum';
import { SearchProviderService } from '../search-provider.service';

vi.mock('../../../../common/utilities/crypto.utility', () => ({
  encryptString: (value: string) => value,
  decryptString: (value: string) => value,
}));

const actor = {
  actorId: 'apidojo/tweet-scraper',
  input: { searchTerms: ['{{query}}'], maxItems: '{{limit}}' },
  fields: { url: 'url', text: 'text' },
  maxItems: 20,
  maxChargeUsd: 0.1,
};
const read = { platform: 'X', what: 'X_SEARCH' };

describe('SearchProviderService: vendor rows are public-content, job-only rows', () => {
  let repository: { findByName: Mock; create: Mock; findById: Mock; update: Mock };
  let service: SearchProviderService;

  const create = (dto: Record<string, unknown>): Promise<unknown> =>
    service.create({
      kind: 'ACTOR_RUN',
      name: 'X actor',
      baseUrl: 'https://api.apify.com',
      secretConfig: { apiKey: 'fake-credential-1' },
      publicConfig: { actor, read },
      ...dto,
    } as never);

  beforeEach(() => {
    repository = {
      findByName: vi.fn(async () => null),
      create: vi.fn(async (data: Record<string, unknown>) => data),
      findById: vi.fn(async () => ({
        id: 'p1',
        kind: 'ACTOR_RUN',
        secretVersion: 1,
        baseUrl: 'https://api.apify.com',
      })),
      update: vi.fn(async (_id: string, data: Record<string, unknown>) => data),
    };
    service = new SearchProviderService(repository as never, {} as never, {} as never, {} as never);
  });

  it('forces job-only on an actor row, even if the caller sent false', async () => {
    await create({ deepResearchOnly: false });
    const saved = repository.create.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(saved['deepResearchOnly']).toBe(true);
    expect(saved['purpose']).toBe('PLATFORM_READ');
  });

  it.each([
    ['cookie', { cookies: [{ name: 'a', value: 'b' }] }],
    ['session', { sessionId: 'x' }],
    ['token', { authToken: 'x' }],
    ['password', { password: 'x' }],
    ['private profile option', { includePrivate: true }],
  ])('refuses a %s in the actor input on save', async (_name, extra) => {
    await expect(
      create({ publicConfig: { actor: { ...actor, input: { ...actor.input, ...extra } }, read } }),
    ).rejects.toMatchObject({ code: ResearchErrorCode.CONFIG_INVALID });
    expect(repository.create).not.toHaveBeenCalled();
  });

  it('refuses an actor row with no actor block', async () => {
    await expect(create({ publicConfig: {} })).rejects.toMatchObject({
      code: ResearchErrorCode.CONFIG_INVALID,
    });
  });

  it('refuses a login key on update and saves nothing', async () => {
    await expect(
      service.update('p1', {
        publicConfig: { actor: { ...actor, input: { cookie: 'x' } }, read },
      } as never),
    ).rejects.toMatchObject({ code: ResearchErrorCode.CONFIG_INVALID });
    expect(repository.update).not.toHaveBeenCalled();
  });

  it('keeps the job-only flags on update when the config is replaced', async () => {
    await service.update('p1', { publicConfig: { actor, read } } as never);
    const data = repository.update.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(data['deepResearchOnly']).toBe(true);
    expect(data['purpose']).toBe('PLATFORM_READ');
  });
});
