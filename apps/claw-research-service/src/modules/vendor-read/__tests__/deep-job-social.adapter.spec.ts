import { DeepJobSocialAdapter } from '../services/deep-job-social.adapter';
import { SocialSearchService } from '../services/social-search.service';
import { VendorPlatform } from '../enums/platform-read-kind.enum';
import { harnessOf } from './support/vendor-services.support';

describe('DeepJobSocialAdapter', () => {
  it('counts the money against the job and returns plain results with platform and cost', async () => {
    const h = await harnessOf(['apify-x-search'], [VendorPlatform.X]);
    const adapter = new DeepJobSocialAdapter(new SocialSearchService(h.service));
    const out = await adapter.search({ jobId: 'job-5', query: 'climate', languages: ['en'] });
    expect(out.results[0]).toEqual({
      url: 'https://x.com/someone/status/1',
      title: expect.any(String),
      snippet: 'First public post about the topic',
      publishedAt: '2026-12-10T10:00:00.000Z',
      platform: 'X',
    });
    expect(out.costMicroUsd).toBe(25_000);
    expect(await h.spend.jobSpent('job-5')).toBe(25_000);
    expect(JSON.stringify(h.actors.run.mock.calls)).not.toContain('job-5');
  });

  it('stays within the money left under the job cap', async () => {
    const h = await harnessOf(['apify-x-search'], [VendorPlatform.X]);
    const adapter = new DeepJobSocialAdapter(new SocialSearchService(h.service));
    const out = await adapter.search({
      jobId: 'job-6',
      query: 'climate',
      languages: [],
      budgetMicroUsd: 1_000,
    });
    expect(out).toEqual({ results: [], costMicroUsd: 0 });
    expect(h.actors.run).not.toHaveBeenCalled();
  });

  it('gives no results and no cost when nothing is switched on', async () => {
    const h = await harnessOf(['apify-x-search'], []);
    const adapter = new DeepJobSocialAdapter(new SocialSearchService(h.service));
    expect(await adapter.search({ jobId: 'j', query: 'q', languages: [] })).toEqual({
      results: [],
      costMicroUsd: 0,
    });
  });
});
