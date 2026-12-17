import { vi } from 'vitest';

import { ActorRunAdapter } from '../../search/adapters/actor-run.adapter';
import { isJobOnlyProvider } from '../../search/utilities/job-only-provider.utility';
import { SearchProviderKind } from '../../../common/enums/search-provider-kind.enum';
import { VendorPlatform } from '../enums/platform-read-kind.enum';
import { VendorSpendService } from '../services/vendor-spend.service';
import { VendorReadError, VendorReadFailure } from '../types/vendor-read-error';
import { FAKE_KEY, FakeRedis, settingsServiceOf, switchesOn } from './support/vendor-read.support';
import { PLATFORM_READ_TEMPLATE_SEEDS } from '../templates/platform-read-templates';
import { ACTOR_REPLIES } from './fixtures/vendor-replies.fixture';

const template = PLATFORM_READ_TEMPLATE_SEEDS.find((t) => t.slug === 'apify-x-search')!;
const request = { query: 'climate', maxResults: 10 };

async function adapterOf(platforms: readonly VendorPlatform[] = [VendorPlatform.X]) {
  const redis = new FakeRedis();
  const settings = await settingsServiceOf(switchesOn(platforms));
  const spend = new VendorSpendService(redis.asService(), settings);
  const client = {
    run: vi.fn(async () => ({ items: ACTOR_REPLIES['apify-x-search'], costMicroUsd: 15_000 })),
    checkKey: vi.fn(async () => {}),
  };
  const adapter = new ActorRunAdapter(client as never, spend, settings);
  const context = (over: Record<string, unknown> = {}) => ({
    baseUrl: template.baseUrl,
    credentials: { apiKey: FAKE_KEY },
    publicConfig: template.config.publicConfig,
    timeoutMs: 60_000,
    deepResearchJobId: 'job-1',
    ...over,
  });
  return { adapter, client, spend, redis, context };
}

describe('ActorRunAdapter', () => {
  it('serves ordinary search results of an actor run, for a Deep research job, and reports the charge', async () => {
    const { adapter, context, spend } = await adapterOf();
    const out = await adapter.search(request, context());
    expect(out.results.map((r) => r.url)).toEqual([
      'https://x.com/someone/status/1',
      'https://x.com/other/status/2',
    ]);
    expect(out.results[0]).toMatchObject({
      providerKind: SearchProviderKind.ACTOR_RUN,
      snippet: 'First public post about the topic',
    });
    expect(out.costMicroUsd).toBe(15_000);
    expect(await spend.jobSpent('job-1')).toBe(15_000);
  });

  it('refuses any call that carries no Deep research job (chat research can never reach it)', async () => {
    const { adapter, context, client } = await adapterOf();
    const error = await adapter
      .search(request, context({ deepResearchJobId: undefined }))
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(VendorReadError);
    expect((error as VendorReadError).failure).toBe(VendorReadFailure.BLOCKED);
    expect(client.run).not.toHaveBeenCalled();
  });

  it('refuses a row whose platform is switched off, a missing key and an invalid config', async () => {
    const off = await adapterOf([]);
    await expect(off.adapter.search(request, off.context())).rejects.toThrow(/switched off/u);
    const { adapter, context } = await adapterOf();
    await expect(adapter.search(request, context({ credentials: {} }))).rejects.toThrow(
      /config or key/u,
    );
    await expect(
      adapter.search(request, context({ publicConfig: { actor: { actorId: 'x' } } })),
    ).rejects.toThrow(/config or key/u);
    const cookie = { ...(template.config.publicConfig as Record<string, unknown>) };
    cookie['actor'] = { ...(cookie['actor'] as object), input: { cookies: [] } };
    await expect(adapter.search(request, context({ publicConfig: cookie }))).rejects.toThrow(
      /config or key/u,
    );
  });

  it('stops at the money cap without starting a run', async () => {
    const { adapter, context, client, spend } = await adapterOf();
    await spend.reserve('job-1', VendorPlatform.X, 390_000);
    await expect(adapter.search(request, context())).rejects.toThrow(/money cap/u);
    expect(client.run).not.toHaveBeenCalled();
  });

  it('books a failed run honestly and rethrows a fixed sentence', async () => {
    const { adapter, context, client, spend } = await adapterOf();
    client.run.mockRejectedValue(
      new VendorReadError(VendorReadFailure.TIMED_OUT, 'Actor run timed out', 30_000),
    );
    await expect(adapter.search(request, context())).rejects.toThrow(/timed out/u);
    expect(await spend.jobSpent('job-1')).toBe(30_000);
  });

  it('health check asks who the key belongs to and never starts a run', async () => {
    const { adapter, context, client } = await adapterOf();
    expect((await adapter.healthCheck(context())).healthy).toBe(true);
    client.checkKey.mockRejectedValue(
      new VendorReadError(VendorReadFailure.REJECTED, 'Actor provider failed: HTTP 401'),
    );
    const bad = await adapter.healthCheck(context());
    expect(bad).toMatchObject({ healthy: false, errorMessage: 'Actor provider failed: HTTP 401' });
    expect(client.run).not.toHaveBeenCalled();
  });
});

describe('job-only providers', () => {
  it.each([
    [{ kind: 'ACTOR_RUN', deepResearchOnly: false, purpose: 'SEARCH' }, true],
    [{ kind: 'GENERIC_HTTP', deepResearchOnly: true, purpose: 'SEARCH' }, true],
    [{ kind: 'GENERIC_HTTP', deepResearchOnly: false, purpose: 'PLATFORM_READ' }, true],
    [{ kind: 'GENERIC_HTTP', deepResearchOnly: false, purpose: 'SEARCH' }, false],
    [{ kind: 'TAVILY', deepResearchOnly: false, purpose: 'SEARCH' }, false],
  ])('%j is job-only: %s', (provider, expected) => {
    expect(isJobOnlyProvider(provider)).toBe(expected);
  });
});
