import { type Mock, vi } from 'vitest';
import { AppConfig } from '../../../../app/config/app.config';
import { ResearchErrorCode } from '../../../../common/enums/research-error-code.enum';
import { BusinessException } from '../../../../common/errors/business.exception';
import { FetchStrategyKind } from '../../../../generated/prisma';
import { FetchPurpose } from '../../enums/fetch-purpose.enum';
import { RobotsOutcome } from '../../enums/robots-outcome.enum';
import { FetchService } from '../fetch.service';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: vi.fn() },
}));

/**
 * One link the user asked for is read even when robots.txt disallows bots, and in exchange it takes
 * the per-site speed limit. Everything else keeps obeying robots.txt (ADR-121 addendum 5).
 */
describe('FetchService - a link the user asked for', () => {
  const url = 'https://example.com/private';
  let orchestrator: { fetchWithEscalation: Mock };
  let jobs: { create: Mock; update: Mock };
  let cache: { findByKey: Mock; upsert: Mock };
  let usage: { reserve: Mock; settle: Mock };
  let takeTurn: Mock;
  let service: FetchService;

  beforeEach(() => {
    (AppConfig.get as Mock).mockReturnValue({
      RESEARCH_DOMAIN_ALLOWLIST: [],
      RESEARCH_DOMAIN_BLOCKLIST: ['blocked.example'],
      RESEARCH_HEADLESS_RENDER_ENABLED: true,
    });
    orchestrator = {
      fetchWithEscalation: vi.fn(async () => ({
        result: {
          url,
          finalUrl: url,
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
      })),
    };
    jobs = { create: vi.fn(async () => ({ id: 'job-1' })), update: vi.fn(async () => ({})) };
    cache = { findByKey: vi.fn(async () => null), upsert: vi.fn(async () => ({})) };
    usage = { reserve: vi.fn(async () => null), settle: vi.fn(async () => {}) };
    takeTurn = vi.fn(async () => true);
    service = new FetchService(
      orchestrator as never,
      {
        evaluate: vi.fn(async () => ({
          outcome: RobotsOutcome.DISALLOWED,
          robotsUrl: 'https://example.com/robots.txt',
          crawlDelayMs: null,
        })),
      } as never,
      jobs as never,
      cache as never,
      usage as never,
      undefined,
      undefined,
      { takeTurn } as never,
    );
  });

  const codeOf = async (call: Promise<unknown>): Promise<string> => {
    const error = await call.catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(BusinessException);
    return (error as BusinessException).code;
  };

  it('reads it although robots.txt disallows, after taking a turn on the site', async () => {
    const result = await service.fetchPage('user-1', { url }, FetchPurpose.USER_LINK);

    expect(result.content).toBe('body');
    expect(takeTurn).toHaveBeenCalledWith(url);
  });

  it('still refuses the same page for any other purpose', async () => {
    await expect(codeOf(service.fetchPage('user-1', { url }))).resolves.toBe(
      ResearchErrorCode.FETCH_ROBOTS_DISALLOWED,
    );
    await expect(codeOf(service.fetchPageForTool('user-1', { url }))).resolves.toBe(
      ResearchErrorCode.FETCH_ROBOTS_DISALLOWED,
    );
    expect(orchestrator.fetchWithEscalation).not.toHaveBeenCalled();
  });

  it('answers busy when the site is over its speed limit: no job, no unit, no request', async () => {
    takeTurn.mockResolvedValue(false);

    await expect(
      codeOf(service.fetchPage('user-1', { url }, FetchPurpose.USER_LINK)),
    ).resolves.toBe(ResearchErrorCode.FETCH_HOST_BUSY);
    expect(jobs.create).not.toHaveBeenCalled();
    expect(usage.reserve).not.toHaveBeenCalled();
    expect(orchestrator.fetchWithEscalation).not.toHaveBeenCalled();
  });

  it('does not spend a turn on a cached page', async () => {
    cache.findByKey.mockResolvedValue({
      url,
      finalUrl: url,
      httpStatus: 200,
      mimeType: 'text/html',
      title: 'A',
      content: 'cached',
      links: [],
      byteSize: 6,
      expiresAt: new Date(Date.now() + 60_000),
    });

    await service.fetchPage('user-1', { url }, FetchPurpose.USER_LINK);

    expect(takeTurn).not.toHaveBeenCalled();
  });

  it('keeps the operator blocklist', async () => {
    await expect(
      codeOf(
        service.fetchPage('user-1', { url: 'https://blocked.example/a' }, FetchPurpose.USER_LINK),
      ),
    ).resolves.toBeDefined();
    expect(orchestrator.fetchWithEscalation).not.toHaveBeenCalled();
  });
});
