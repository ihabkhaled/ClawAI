import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

import { AppConfig } from '../../../../app/config/app.config';
import { FetchStrategyKind } from '../../../../generated/prisma';
import { pagePicturesSchema } from '../../dto/page-pictures.dto';
import { RobotsOutcome } from '../../enums/robots-outcome.enum';
import { FetchService } from '../fetch.service';

vi.mock('../../../../app/config/app.config', () => ({ AppConfig: { get: vi.fn() } }));

const PAGE = 'https://news.example/story';

/** ADR-359: a page's own picture address is kept with the cached page and looked up from there only. */
describe('FetchService - page pictures', () => {
  const orchestrator = { fetchWithEscalation: vi.fn() };
  const usage = { record: vi.fn(), reserve: vi.fn(async () => null), settle: vi.fn() };
  const store = new Map<string, { finalUrl: string; pictureUrl?: string | null }>();
  const cache = {
    findByKey: vi.fn(async () => null),
    upsert: vi.fn(async (key: string, page: { finalUrl: string; pictureUrl?: string | null }) => {
      store.set(key, page);
    }),
    findPictures: vi.fn(async (keys: readonly string[], urls: readonly string[]) =>
      [...store].flatMap(([key, { finalUrl, pictureUrl }]) =>
        typeof pictureUrl === 'string' && (keys.includes(key) || urls.includes(finalUrl))
          ? [{ key, finalUrl, pictureUrl }]
          : [],
      ),
    ),
  };
  let service: FetchService;

  function serve(metadata: unknown, finalUrl = PAGE): void {
    orchestrator.fetchWithEscalation.mockResolvedValue({
      result: {
        url: PAGE,
        finalUrl,
        httpStatus: 200,
        mimeType: 'text/html',
        title: 'T',
        content: 'c',
        links: [],
        byteSize: 1,
        cacheHit: false,
        latencyMs: 1,
        servedBy: FetchStrategyKind.HTTP_TLS_IMPERSONATE,
        metadata,
      },
      attempts: [],
    });
  }

  function config(blocked: string[] = []): void {
    (AppConfig.get as Mock).mockReturnValue({
      RESEARCH_DOMAIN_ALLOWLIST: [],
      RESEARCH_DOMAIN_BLOCKLIST: blocked,
      RESEARCH_HEADLESS_RENDER_ENABLED: true,
    });
  }

  beforeEach(() => {
    vi.clearAllMocks();
    store.clear();
    config();
    serve({ openGraph: { image: 'https://cdn.example/a.jpg' }, twitterCard: {} });
    service = new FetchService(
      orchestrator as never,
      {
        evaluate: async () => ({
          outcome: RobotsOutcome.ALLOWED,
          robotsUrl: 'https://news.example/robots.txt',
          crawlDelayMs: null,
        }),
      } as never,
      { create: async () => ({ id: 'job-1' }), update: async () => ({}) } as never,
      cache as never,
      usage as never,
    );
  });

  it('finds the picture of a page it read, opening nothing and spending nothing', async () => {
    await service.fetchPage('user-1', { url: PAGE });
    vi.clearAllMocks();

    await expect(service.findPagePictures([PAGE, PAGE])).resolves.toEqual([
      { url: PAGE, pictureUrl: 'https://cdn.example/a.jpg' },
    ]);
    expect(orchestrator.fetchWithEscalation).not.toHaveBeenCalled();
    expect(usage.reserve).not.toHaveBeenCalled();
    expect(usage.record).not.toHaveBeenCalled();
  });

  it('finds it by the address after redirects, which is the one an answer cites', async () => {
    const after = 'https://www.news.example/story/';
    serve({ openGraph: { image: '/a.jpg' }, twitterCard: {} }, after);
    await service.fetchPage('user-1', { url: PAGE });

    await expect(service.findPagePictures([after])).resolves.toEqual([
      { url: after, pictureUrl: 'https://www.news.example/a.jpg' },
    ]);
  });

  it('answers nothing for a page it never read or an address that is not one', async () => {
    await expect(
      service.findPagePictures(['https://other.example/', 'not an address']),
    ).resolves.toEqual([]);
  });

  it('forgets the picture when the page no longer names one', async () => {
    await service.fetchPage('user-1', { url: PAGE });
    serve(undefined);
    await service.fetchPage('user-1', { url: PAGE });

    await expect(service.findPagePictures([PAGE])).resolves.toEqual([]);
  });

  it.each(['news.example', 'cdn.example'])(
    'keeps to the operator block list for the page and for the picture (%s)',
    async (blocked) => {
      await service.fetchPage('user-1', { url: PAGE });
      config([blocked]);

      await expect(service.findPagePictures([PAGE])).resolves.toEqual([]);
    },
  );

  it('takes at most 50 pages a call and no extra fields', () => {
    expect(pagePicturesSchema.safeParse({ urls: Array(50).fill(PAGE) }).success).toBe(true);
    expect(pagePicturesSchema.safeParse({ urls: Array(51).fill(PAGE) }).success).toBe(false);
    expect(pagePicturesSchema.safeParse({ urls: [] }).success).toBe(false);
    expect(pagePicturesSchema.safeParse({ urls: [PAGE], userId: 'x' }).success).toBe(false);
  });
});
