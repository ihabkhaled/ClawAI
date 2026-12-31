import { type Mock, vi } from 'vitest';
import { AppConfig } from '../../../../app/config/app.config';
import { ResearchErrorCode } from '../../../../common/enums/research-error-code.enum';
import { BusinessException } from '../../../../common/errors/business.exception';
import { FetchStrategyKind } from '../../../../generated/prisma';
import { FetchPurpose } from '../../enums/fetch-purpose.enum';
import { RobotsOutcome } from '../../enums/robots-outcome.enum';
import { setAdminBlockedDomains } from '../../utilities/reading-block-registry.utility';
import { FetchService } from '../fetch.service';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: vi.fn() },
}));

/** A redirect to another host is read only when that host's robots.txt allows the page (same rules as a first request). */
describe('FetchService - a redirect to another host', () => {
  const start = 'https://news.example/story';
  const landed = 'https://other.example/article';
  let evaluate: Mock;
  let cache: { findByKey: Mock; upsert: Mock };
  let usage: { reserve: Mock; settle: Mock };
  let service: FetchService;

  const answer = (finalUrl: string) => ({
    result: {
      url: start,
      finalUrl,
      httpStatus: 200,
      mimeType: 'text/html',
      title: 'A',
      content: 'body',
      links: [],
      byteSize: 4,
      cacheHit: false,
      latencyMs: 3,
      servedBy: FetchStrategyKind.HTTP_PLAIN,
    },
    attempts: [],
  });

  const build = (finalUrl: string) => {
    (AppConfig.get as Mock).mockReturnValue({
      RESEARCH_DOMAIN_ALLOWLIST: [],
      RESEARCH_DOMAIN_BLOCKLIST: [],
      RESEARCH_HEADLESS_RENDER_ENABLED: true,
    });
    evaluate = vi.fn(async (url: string) => ({
      outcome:
        new URL(url).host === 'other.example' ? RobotsOutcome.DISALLOWED : RobotsOutcome.ALLOWED,
      robotsUrl: `${new URL(url).origin}/robots.txt`,
      crawlDelayMs: null,
    }));
    cache = { findByKey: vi.fn(async () => null), upsert: vi.fn(async () => ({})) };
    usage = { reserve: vi.fn(async () => null), settle: vi.fn(async () => {}) };
    service = new FetchService(
      { fetchWithEscalation: vi.fn(async () => answer(finalUrl)) } as never,
      { evaluate } as never,
      { create: vi.fn(async () => ({ id: 'job-1' })), update: vi.fn(async () => ({})) } as never,
      cache as never,
      usage as never,
    );
  };

  const codeOf = async (call: Promise<unknown>): Promise<string> => {
    const error = await call.catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(BusinessException);
    return (error as BusinessException).code;
  };

  it('refuses the page when the landing host disallows it, stores nothing and releases the unit', async () => {
    build(landed);

    await expect(codeOf(service.fetchPage('user-1', { url: start }))).resolves.toBe(
      ResearchErrorCode.FETCH_ROBOTS_DISALLOWED,
    );

    expect(evaluate).toHaveBeenCalledWith(landed);
    expect(cache.upsert).not.toHaveBeenCalled();
    expect(usage.settle).toHaveBeenCalledWith(null, 'RELEASE');
  });

  it('reads it when the landing host allows it', async () => {
    build('https://fine.example/article');

    const result = await service.fetchPage('user-1', { url: start });

    expect(result.content).toBe('body');
  });

  it('asks nothing extra for a redirect inside one site', async () => {
    build('https://news.example/other-path');

    await service.fetchPage('user-1', { url: start });

    expect(evaluate).toHaveBeenCalledTimes(1);
  });

  describe('to a site an admin blocked', () => {
    beforeEach(() => setAdminBlockedDomains(['blocked.example']));
    afterEach(() => setAdminBlockedDomains([]));

    it.each([FetchPurpose.PAGE, FetchPurpose.USER_LINK])(
      'refuses it and keeps nothing for purpose %s',
      async (purpose) => {
        build('https://blocked.example/x');

        await expect(codeOf(service.fetchPage('user-1', { url: start }, purpose))).resolves.toBe(
          ResearchErrorCode.DOMAIN_BLOCKED,
        );

        expect(cache.upsert).not.toHaveBeenCalled();
        expect(usage.settle).toHaveBeenCalledWith(null, 'RELEASE');
      },
    );

    it('does not serve a page kept from before the block', async () => {
      build(start);
      cache.findByKey.mockResolvedValue({
        finalUrl: 'https://blocked.example/x',
        expiresAt: new Date(Date.now() + 60_000),
      });

      await expect(
        codeOf(service.fetchPage('user-1', { url: start }, FetchPurpose.USER_LINK)),
      ).resolves.toBe(ResearchErrorCode.DOMAIN_BLOCKED);
    });

    it('answers a sibling which addresses are allowed', () => {
      build(start);

      expect(
        service.allowedAddresses(['https://img.blocked.example/1', 'https://ok.example/2', 'x']),
      ).toEqual(['https://ok.example/2']);
    });
  });

  it('keeps the exception of a link a person handed us', async () => {
    build(landed);

    const result = await service.fetchPage('user-1', { url: start }, FetchPurpose.USER_LINK);

    expect(result.finalUrl).toBe(landed);
  });
});
