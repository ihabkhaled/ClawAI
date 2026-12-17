import { vi } from 'vitest';

import { BusinessException } from '../../../common/errors/business.exception';
import { type VendorPlatform } from '../enums/platform-read-kind.enum';
import { ProviderTryService } from '../services/provider-try.service';
import { VENDOR_TRY_MESSAGES } from '../constants/vendor-try-samples.constants';
import { VendorReadError, VendorReadFailure } from '../types/vendor-read-error';
import { FAKE_KEY } from './support/vendor-read.support';
import { harnessOf, rowOfTemplate } from './support/vendor-services.support';

async function tryHarness(
  slug: string,
  platforms: readonly VendorPlatform[],
  settings: Record<string, string> = {},
  apiKey: string = FAKE_KEY,
) {
  const h = await harnessOf([slug], platforms, settings);
  const provider = rowOfTemplate(slug);
  const providers = {
    loadOrThrow: vi.fn(async () => provider),
    buildContext: vi.fn(async () => ({ credentials: { apiKey } })),
    tryOut: vi.fn(async () => ({ ok: true, latencyMs: 1, query: 'q', results: [] })),
    testConnection: vi.fn(
      async (_id: string, probe?: (p: unknown) => Promise<unknown>): Promise<unknown> =>
        probe === undefined ? { healthy: true, latencyMs: 0 } : probe(provider),
    ),
  };
  const service = new ProviderTryService(providers as never, h.service);
  return { ...h, providers, service };
}

describe('ProviderTryService: the admin Try and Test of a paid vendor row', () => {
  it('reads a mapped row with its safe sample through the job path, with the platform still switched off', async () => {
    const h = await tryHarness('serpent-reddit-search', []);
    const result = await h.service.tryOut('id-serpent-reddit-search');
    expect(result.ok).toBe(true);
    expect(result.query).toBe('python');
    expect(h.mapped.read.mock.calls[0]?.[3]).toBe('python');
    // At most the Try item count is asked.
    expect(h.mapped.read.mock.calls[0]?.[4]).toBe(3);
    expect(result.results[0]?.url).toContain('reddit.com');
    expect(h.providers.tryOut).not.toHaveBeenCalled();
  });

  it('counts the money in the daily vendor counter under a one-off id, never a job id', async () => {
    const h = await tryHarness('serpent-reddit-search', []);
    await h.service.tryOut('id-serpent-reddit-search');
    expect(h.redis.total(':day:')).toBeGreaterThan(0);
    const keys = [...h.redis.counters.keys()];
    expect(keys.some((key) => key.includes('job:admin-try:'))).toBe(true);
  });

  it('runs an actor row under the tiny cap of its own, told to the vendor, and counts what it reports', async () => {
    const h = await tryHarness('apify-x-search', []);
    const result = await h.service.tryOut('id-apify-x-search');
    expect(result.ok).toBe(true);
    const [, actor] = h.actors.run.mock.calls[0] as unknown as [
      string,
      { maxChargeUsd: number; maxItems: number },
    ];
    expect(actor.maxChargeUsd).toBe(0.05);
    expect(actor.maxItems).toBe(3);
    expect(result.query).toBe('nasa');
    expect(h.redis.total(':day:')).toBe(25_000 * 1);
  });

  it('honours the settings: a cap of 0 turns Try off and nothing is asked', async () => {
    const h = await tryHarness('apify-x-search', [], {
      'research.vendorTryMaxChargeMicroUsd': '0',
    });
    const result = await h.service.tryOut('id-apify-x-search');
    expect(result.ok).toBe(false);
    expect(result.errorMessage).toBe(VENDOR_TRY_MESSAGES.cap);
    expect(h.actors.run).not.toHaveBeenCalled();
  });

  it('stops at the platform day cap like a job does', async () => {
    const h = await tryHarness('apify-x-search', [], { 'research.vendorDayCapMicroUsd': '10000' });
    const result = await h.service.tryOut('id-apify-x-search');
    expect(result.errorMessage).toBe(VENDOR_TRY_MESSAGES.cap);
    expect(h.actors.run).not.toHaveBeenCalled();
  });

  it('uses the admin text when it passes the same checks as a job input, and refuses the rest with a 400', async () => {
    const h = await tryHarness('serpent-x-profile', []);
    const result = await h.service.tryOut('id-serpent-x-profile', '@spacex');
    expect(result.query).toBe('spacex');
    expect(h.mapped.read.mock.calls[0]?.[3]).toBe('spacex');
    await expect(h.service.tryOut('id-serpent-x-profile', 'two words')).rejects.toBeInstanceOf(
      BusinessException,
    );
    await expect(h.service.tryOut('id-serpent-x-profile', 'a@b.example')).rejects.toBeInstanceOf(
      BusinessException,
    );
    expect(h.mapped.read).toHaveBeenCalledTimes(1);
  });

  it('says a key is missing without asking the vendor', async () => {
    const h = await tryHarness('serpent-reddit-search', [], {}, '');
    const result = await h.service.tryOut('id-serpent-reddit-search');
    expect(result.errorMessage).toBe(VENDOR_TRY_MESSAGES.keyMissing);
    expect(h.mapped.read).not.toHaveBeenCalled();
  });

  it('shows only fixed sentences for a failure, never a word of the vendor or the error', async () => {
    const cases: Array<[VendorReadFailure, string]> = [
      [VendorReadFailure.TIMED_OUT, VENDOR_TRY_MESSAGES.slow],
      [VendorReadFailure.UNREADABLE, VENDOR_TRY_MESSAGES.unreadable],
      [VendorReadFailure.RATE_LIMITED, VENDOR_TRY_MESSAGES.rate],
      [VendorReadFailure.UNREACHABLE, VENDOR_TRY_MESSAGES.failed],
    ];
    for (const [failure, sentence] of cases) {
      const h = await tryHarness('serpent-reddit-search', []);
      h.mapped.read.mockRejectedValue(new VendorReadError(failure, 'secret vendor text sk-live'));
      const result = await h.service.tryOut('id-serpent-reddit-search');
      expect(result.ok).toBe(false);
      expect(result.errorMessage).toBe(sentence);
      expect(JSON.stringify(result)).not.toContain('secret vendor text');
    }
  });

  it('tells the admin the status and kind the vendor named, never its text', async () => {
    const h = await tryHarness('serpent-substack-posts', []);
    h.mapped.read.mockRejectedValue(
      new VendorReadError(
        VendorReadFailure.UNREACHABLE,
        'Vendor read failed: HTTP 404 (not_found)',
      ),
    );
    const notFound = await h.service.tryOut('id-serpent-substack-posts');
    expect(notFound.errorMessage).toBe(
      'The vendor does not know this sample. Type another one (HTTP 404, not_found)',
    );
    h.mapped.read.mockRejectedValue(
      new VendorReadError(VendorReadFailure.UNREACHABLE, 'Vendor read failed: HTTP 503'),
    );
    expect((await h.service.tryOut('id-serpent-substack-posts')).errorMessage).toBe(
      'The vendor had an error. Try again later (HTTP 503)',
    );
    h.mapped.read.mockRejectedValue(
      new VendorReadError(VendorReadFailure.REJECTED, 'Actor provider failed: HTTP 401'),
    );
    expect((await h.service.tryOut('id-serpent-substack-posts')).errorMessage).toBe(
      'The vendor refused the key or the request (HTTP 401)',
    );
  });

  it('keeps the search adapter path for a row that is not a vendor read, with the fixed sentence or vetted words', async () => {
    const h = await tryHarness('serpent-reddit-search', []);
    h.providers.loadOrThrow.mockResolvedValue({
      id: 'w',
      kind: 'TAVILY',
      publicConfig: {},
    } as never);
    await h.service.tryOut('w');
    expect(h.providers.tryOut).toHaveBeenLastCalledWith('w', undefined);
    await h.service.tryOut('w', ' vector databases ');
    expect(h.providers.tryOut).toHaveBeenLastCalledWith('w', 'vector databases');
    await expect(h.service.tryOut('w', 'a@b.example')).rejects.toBeInstanceOf(BusinessException);
  });

  it('Test of a mapped row is the same sample read, and a failure is a fixed sentence', async () => {
    const h = await tryHarness('serpent-reddit-search', []);
    expect(await h.service.test('id-serpent-reddit-search')).toMatchObject({ healthy: true });
    expect(h.mapped.read).toHaveBeenCalledTimes(1);
    h.mapped.read.mockRejectedValue(new VendorReadError(VendorReadFailure.UNREACHABLE, 'raw'));
    expect(await h.service.test('id-serpent-reddit-search')).toMatchObject({
      healthy: false,
      errorMessage: VENDOR_TRY_MESSAGES.failed,
    });
  });

  it('Test of an actor row stays the free key check: no run is ever started to test', async () => {
    const h = await tryHarness('apify-x-search', []);
    await h.service.test('id-apify-x-search');
    expect(h.providers.testConnection).toHaveBeenCalledWith('id-apify-x-search');
    expect(h.actors.run).not.toHaveBeenCalled();
  });
});
