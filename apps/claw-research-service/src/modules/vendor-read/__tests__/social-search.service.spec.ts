import { SocialSearchService } from '../services/social-search.service';
import { VendorPlatform } from '../enums/platform-read-kind.enum';
import { VendorReadError, VendorReadFailure } from '../types/vendor-read-error';
import { VendorSkipReason } from '../types/vendor-read.types';
import { harnessOf } from './support/vendor-services.support';

const ALL = [
  VendorPlatform.X,
  VendorPlatform.REDDIT,
  VendorPlatform.FACEBOOK,
  VendorPlatform.TIKTOK,
];
const SLUGS = [
  'apify-x-search',
  'serpent-reddit-search',
  'apify-facebook-search',
  'serpent-tiktok-search',
];

describe('SocialSearchService', () => {
  it('adds the cost of a failed call to the search total, so nothing billed is lost', async () => {
    const h = await harnessOf(['apify-x-search'], [VendorPlatform.X]);
    h.actors.run.mockRejectedValue(new VendorReadError(VendorReadFailure.TIMED_OUT, 'x', 40_000));
    const out = await new SocialSearchService(h.service).search({
      jobId: 'j',
      query: 'climate',
      languages: [],
    });
    expect(out.results).toEqual([]);
    expect(out.costMicroUsd).toBe(40_000);
    expect(out.costMicroUsd).toBe(await h.spend.jobSpent('j'));
  });

  it('returns ordinary results with platform, author handle, date and link', async () => {
    const h = await harnessOf(SLUGS, ALL);
    const out = await new SocialSearchService(h.service).search({
      jobId: 'j',
      query: 'climate',
      languages: ['en'],
    });
    const x = out.results.find((r) => r.platform === 'X');
    expect(x).toMatchObject({
      url: 'https://x.com/someone/status/1',
      authorHandle: 'someone',
      publishedAt: '2026-12-10T10:00:00.000Z',
      snippet: 'First public post about the topic',
      providers: ['Apify X keyword search'],
    });
    expect(out.results.map((r) => r.platform)).toEqual(
      expect.arrayContaining(['X', 'Reddit', 'Facebook', 'TikTok']),
    );
    expect(new Set(out.results.map((r) => r.id)).size).toBe(out.results.length);
    expect(out.costMicroUsd).toBe(25_000 * 2 + 120 + 3_000);
  });

  it('asks only the platforms the plan chose', async () => {
    const h = await harnessOf(SLUGS, ALL);
    const out = await new SocialSearchService(h.service).search({
      jobId: 'j',
      query: 'q',
      languages: [],
      platforms: [VendorPlatform.REDDIT],
    });
    expect(out.results.every((r) => r.platform === 'Reddit')).toBe(true);
    expect(h.actors.run).not.toHaveBeenCalled();
  });

  it('asks nothing for a switched-off platform and reports no skip for it', async () => {
    const h = await harnessOf(SLUGS, [VendorPlatform.REDDIT]);
    const out = await new SocialSearchService(h.service).search({
      jobId: 'j',
      query: 'q',
      languages: [],
    });
    expect(out.results.every((r) => r.platform === 'Reddit')).toBe(true);
    expect(out.skipped).toEqual([]);
    expect(h.actors.run).not.toHaveBeenCalled();
  });

  it('continues past a cap and a failure, naming each skipped platform', async () => {
    const h = await harnessOf(SLUGS, ALL, { 'research.vendorFacebookJobCapMicroUsd': '1000' });
    h.actors.run.mockImplementation(async (_k: string, actor: { actorId: string }) => {
      if (actor.actorId === 'apidojo/tweet-scraper') {
        throw new VendorReadError(VendorReadFailure.RUN_FAILED, 'x');
      }
      return { items: [], costMicroUsd: 0 };
    });
    const out = await new SocialSearchService(h.service).search({
      jobId: 'j',
      query: 'q',
      languages: [],
    });
    expect(out.skipped).toEqual(
      expect.arrayContaining([
        { platform: VendorPlatform.X, reason: VendorSkipReason.FAILED },
        { platform: VendorPlatform.FACEBOOK, reason: VendorSkipReason.JOB_CAP },
      ]),
    );
    expect(out.results.some((r) => r.platform === 'Reddit')).toBe(true);
  });

  it('is skipped on out of credit but the job goes on with the other platforms', async () => {
    const h = await harnessOf(SLUGS, ALL);
    h.actors.run.mockRejectedValue(new VendorReadError(VendorReadFailure.OUT_OF_CREDIT, 'x'));
    const out = await new SocialSearchService(h.service).search({
      jobId: 'j',
      query: 'q',
      languages: [],
    });
    expect(out.skipped.map((s) => s.reason)).toContain(VendorSkipReason.OUT_OF_CREDIT);
    expect(out.results.length).toBeGreaterThan(0);
  });

  it('sends a vendor only vetted search words: an email or a key-shaped word sends nothing', async () => {
    const h = await harnessOf(SLUGS, ALL);
    const service = new SocialSearchService(h.service);
    for (const query of [
      'write to someone@example.org',
      'key abcdef0123456789abcdef0123456789ab',
    ]) {
      const out = await service.search({ jobId: 'j', query, languages: [] });
      expect(out).toEqual({ results: [], skipped: [], costMicroUsd: 0 });
    }
    expect(h.actors.run).not.toHaveBeenCalled();
    expect(h.mapped.read).not.toHaveBeenCalled();
  });

  it('turns the words into one hashtag for a hashtag row, and refuses words with no letters', async () => {
    const h = await harnessOf(['apify-instagram-hashtag'], [VendorPlatform.INSTAGRAM]);
    const service = new SocialSearchService(h.service);
    await service.search({ jobId: 'j', query: 'climate change!', languages: [] });
    expect(h.actors.run.mock.calls[0]?.[2]).toBe('climatechange');
    h.actors.run.mockClear();
    await service.search({ jobId: 'j', query: '!!! ???', languages: [] });
    expect(h.actors.run).not.toHaveBeenCalled();
  });

  it('never runs a profile or channel row for search words, only through readHandle with a plain handle', async () => {
    const h = await harnessOf(['serpent-x-profile'], [VendorPlatform.X]);
    const service = new SocialSearchService(h.service);
    expect((await service.search({ jobId: 'j', query: 'q', languages: [] })).results).toEqual([]);
    expect(h.mapped.read).not.toHaveBeenCalled();
    const bad = await service.readHandle('j', 'X_PROFILE' as never, VendorPlatform.X, 'a/b?c=1');
    expect(bad.results).toEqual([]);
    const ok = await service.readHandle('j', 'X_PROFILE' as never, VendorPlatform.X, '@someone');
    expect(ok.results[0]?.platform).toBe('X');
    expect(h.mapped.read.mock.calls[0]?.[3]).toBe('someone');
  });

  it('drops a result with no link and does not repeat a link', async () => {
    const h = await harnessOf(['apify-x-search'], [VendorPlatform.X]);
    h.actors.run.mockResolvedValue({
      items: [
        { url: 'https://x.com/a/status/1', text: 't' },
        { url: 'https://x.com/a/status/1', text: 'dup' },
        { text: 'no link' },
      ],
      costMicroUsd: 0,
    });
    const out = await new SocialSearchService(h.service).search({
      jobId: 'j',
      query: 'q',
      languages: [],
    });
    expect(out.results.map((r) => r.url)).toEqual(['https://x.com/a/status/1']);
  });
});
