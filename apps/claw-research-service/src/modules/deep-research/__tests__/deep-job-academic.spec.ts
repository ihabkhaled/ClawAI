import { beforeEach, describe, expect, it } from 'vitest';

import {
  PlatformAccessMethod,
  PlatformApiKind,
  PlatformCategory,
  ResearchJobStatus,
  ResearchSourceType,
} from '../../../generated/prisma';
import {
  openSocialPlatformsOf,
  sourceTypeOfPlatform,
} from '../utilities/deep-job-academic.utility';
import { planStateOf } from '../utilities/deep-job-plan-state.utility';
import { type DeepHarness, makeHarness, makeJob } from './deep-research-harness';

const platform = (
  slug: string,
  category: PlatformCategory = PlatformCategory.ACADEMIC,
  accessMethod: PlatformAccessMethod = PlatformAccessMethod.OFFICIAL_API,
): Record<string, unknown> => ({ slug, name: slug, category, accessMethod, domains: [] });

describe('academic sources of a background research job', () => {
  let harness: DeepHarness;

  beforeEach(() => {
    harness = makeHarness();
    harness.state.platforms = [
      platform('openalex'),
      platform('arxiv'),
      platform('nature', PlatformCategory.ACADEMIC, PlatformAccessMethod.SITE_SEARCH),
      platform('github', PlatformCategory.TECHNICAL),
    ];
  });

  it('asks the academic APIs once per job, with the topic, and keeps what they found', async () => {
    harness.store.add(makeJob({ maxQueries: 12, maxPages: 6 }));

    await harness.worker.processNext();

    expect(harness.runApiPlatforms).toHaveBeenCalledOnce();
    const [userId, asked, query] = harness.runApiPlatforms.mock.calls[0] ?? [];
    expect(userId).toBe('user-1');
    expect((asked as Array<{ slug: string }>).map((row) => row.slug)).toEqual([
      'openalex',
      'arxiv',
    ]);
    expect(query).toBe('solar panel recycling in Europe');
    const urls = harness.store.finals[0]?.bundle?.items.map((item) => item.url);
    expect(urls).toContain('https://openalex.example/paper');
    expect(urls).toContain('https://arxiv.example/paper');
  });

  it('counts the round as one search of the cap and meters every platform request', async () => {
    harness.state.prices = { ...harness.state.prices, platformCall: 7 };
    harness.store.add(makeJob({ maxQueries: 12, maxPages: 40 }));

    await harness.worker.processNext();

    const job = harness.store.job();
    expect(job.status).toBe(ResearchJobStatus.COMPLETED);
    expect(job.queriesUsed).toBe(12);
    expect(harness.executeExpansion).toHaveBeenCalledTimes(11);
    expect(job.platformCalls).toBe(2);
    expect(job.costMicroUsd).toBe(14n);
    expect(planStateOf(job.planState).academicAsked).toBe(true);
  });

  it('does not ask when the money cap cannot cover the round', async () => {
    harness.state.prices = { ...harness.state.prices, platformCall: 100 };
    harness.store.add(makeJob({ maxQueries: 6, maxCostMicroUsd: 50n }));

    await harness.worker.processNext();

    expect(harness.runApiPlatforms).not.toHaveBeenCalled();
    expect(harness.store.job().queriesUsed).toBe(6);
  });

  it('asks nobody when no academic API is enabled', async () => {
    harness.state.platforms = [platform('github', PlatformCategory.TECHNICAL)];
    harness.store.add(makeJob({ maxQueries: 6 }));

    await harness.worker.processNext();

    expect(harness.runApiPlatforms).not.toHaveBeenCalled();
    expect(harness.executeExpansion).toHaveBeenCalledTimes(6);
  });

  it('does not ask again after a worker died with the round already charged', async () => {
    harness.store.add(makeJob({ maxQueries: 12 }));
    harness.store.failNextResultCheckpoint = true;

    await harness.worker.processNext();
    await harness.store.releaseTokens([harness.store.job().leaseToken ?? '']);
    harness.store.jobs.set('job-1', { ...harness.store.job(), nextRunAt: new Date(0) });
    await harness.worker.processNext();

    expect(harness.runApiPlatforms).toHaveBeenCalledOnce();
    expect(harness.store.job().queriesUsed).toBeLessThanOrEqual(12);
  });
  describe('open social networks in the same round', () => {
    const social = (slug: string, apiKind: PlatformApiKind, category: PlatformCategory) => ({
      ...platform(slug, category),
      apiKind,
    });
    const rows = (): Array<Record<string, unknown>> => [
      social('mastodon-social', PlatformApiKind.MASTODON_TAG, PlatformCategory.SOCIAL),
      social('mastodon-online', PlatformApiKind.MASTODON_TAG, PlatformCategory.SOCIAL),
      social('fosstodon', PlatformApiKind.MASTODON_TAG, PlatformCategory.SOCIAL),
      social('lemmy-world', PlatformApiKind.LEMMY_SEARCH, PlatformCategory.FORUM),
      social('bluesky', PlatformApiKind.BLUESKY_SEARCH, PlatformCategory.SOCIAL),
    ];

    it('asks one row of each network first and at most four rows, never more', () => {
      const picked = openSocialPlatformsOf(rows() as never).map((row) => row.slug);
      expect(picked).toEqual(['mastodon-social', 'lemmy-world', 'bluesky', 'mastodon-online']);
      expect(openSocialPlatformsOf([platform('openalex')] as never)).toEqual([]);
    });

    it('counts a Lemmy result as a forum and Bluesky or Mastodon as social, academic stays academic', () => {
      const [mastodon, , , lemmy, bluesky] = rows();
      expect(sourceTypeOfPlatform(mastodon as never)).toBe(ResearchSourceType.SOCIAL);
      expect(sourceTypeOfPlatform(lemmy as never)).toBe(ResearchSourceType.FORUM);
      expect(sourceTypeOfPlatform(bluesky as never)).toBe(ResearchSourceType.SOCIAL);
      expect(sourceTypeOfPlatform({ apiKind: PlatformApiKind.ARXIV })).toBe(
        ResearchSourceType.ACADEMIC,
      );
      expect(sourceTypeOfPlatform(undefined)).toBe(ResearchSourceType.ACADEMIC);
    });

    it('a job asks the academic and the open social rows in its one round and keeps their sources typed', async () => {
      harness.state.platforms = [...harness.state.platforms, ...rows()];
      harness.store.add(makeJob({ maxQueries: 12, maxPages: 20 }));

      await harness.worker.processNext();

      expect(harness.runApiPlatforms).toHaveBeenCalledOnce();
      const asked = (harness.runApiPlatforms.mock.calls[0]?.[1] as Array<{ slug: string }>).map(
        (row) => row.slug,
      );
      expect(asked).toEqual([
        'openalex',
        'arxiv',
        'mastodon-social',
        'lemmy-world',
        'bluesky',
        'mastodon-online',
      ]);
      const typeOf = (host: string): string | undefined =>
        harness.store.sources.get('job-1')?.find((row) => row.host.includes(host))?.sourceType;
      expect(typeOf('lemmy-world.example')).toBe(ResearchSourceType.FORUM);
      expect(typeOf('bluesky.example')).toBe(ResearchSourceType.SOCIAL);
      expect(typeOf('mastodon-social.example')).toBe(ResearchSourceType.SOCIAL);
      expect(typeOf('openalex.example')).toBe(ResearchSourceType.ACADEMIC);
    });

    it('a failing round never stops the job', async () => {
      harness.state.platforms = [...harness.state.platforms, ...rows()];
      harness.runApiPlatforms.mockRejectedValueOnce(new Error('network down'));
      harness.store.add(makeJob({ maxQueries: 12, maxPages: 20 }));

      await harness.worker.processNext();

      expect(harness.store.job().status).toBe(ResearchJobStatus.COMPLETED);
    });
  });
});
