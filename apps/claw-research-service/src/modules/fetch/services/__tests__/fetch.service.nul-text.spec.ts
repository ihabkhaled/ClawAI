import { type Mock, vi } from 'vitest';
import { AppConfig } from '../../../../app/config/app.config';
import { FetchStrategyKind } from '../../../../generated/prisma';
import { RobotsOutcome } from '../../enums/robots-outcome.enum';
import { FetchService } from '../fetch.service';
import type { FetchStrategyOrchestratorService } from '../fetch-strategy-orchestrator.service';
import type { RobotsPolicyService } from '../robots-policy.service';
import type { FetchJobRepository } from '../../repositories/fetch-job.repository';
import type { PageCacheRepository } from '../../repositories/page-cache.repository';
import type { ResearchUsageService } from '../../../../common/services/research-usage.service';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: vi.fn() },
}));

/**
 * PostgreSQL text cannot hold a NUL character (0x00): the write fails with a database error. A fetched PDF or page can
 * carry one in its extracted text, so the text is cleaned before the cache and the job row are written
 * (the failure seen in the 2026-12-01 research QA).
 */
describe('FetchService — NUL characters in fetched text', () => {
  const appConfigGet = AppConfig.get as Mock;
  let orchestrator: { fetchWithEscalation: Mock };
  let jobs: { create: Mock; update: Mock };
  let cache: { findByKey: Mock; upsert: Mock };
  let service: FetchService;

  const served = {
    url: 'https://example.com/report.pdf',
    finalUrl: 'https://example.com/report.pdf',
    httpStatus: 200,
    mimeType: 'application/pdf',
    title: 'Rep\u0000ort',
    content: 'before\u0000after\u0000',
    links: [],
    byteSize: 20,
    cacheHit: false,
    latencyMs: 3,
    servedBy: FetchStrategyKind.HTTP_TLS_IMPERSONATE,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    appConfigGet.mockReturnValue({
      RESEARCH_DOMAIN_ALLOWLIST: [],
      RESEARCH_DOMAIN_BLOCKLIST: [],
      RESEARCH_HEADLESS_RENDER_ENABLED: true,
    });
    orchestrator = { fetchWithEscalation: vi.fn(async () => ({ result: served, attempts: [] })) };
    const robots = {
      evaluate: vi.fn(async () => ({
        outcome: RobotsOutcome.ALLOWED,
        robotsUrl: 'https://example.com/robots.txt',
        crawlDelayMs: null,
      })),
    };
    jobs = { create: vi.fn(async () => ({ id: 'job-1' })), update: vi.fn(async () => ({})) };
    cache = { findByKey: vi.fn(async () => null), upsert: vi.fn(async () => ({})) };
    service = new FetchService(
      orchestrator as unknown as FetchStrategyOrchestratorService,
      robots as unknown as RobotsPolicyService,
      jobs as unknown as FetchJobRepository,
      cache as unknown as PageCacheRepository,
      {
        record: vi.fn(async () => {}),
        reserve: vi.fn(async () => null),
        settle: vi.fn(async () => {}),
      } as unknown as ResearchUsageService,
    );
  });

  it('writes the page text and title to the cache and the job without NUL characters', async () => {
    await service.fetchPage('user-1', { url: 'https://example.com/report.pdf' });

    const cached = cache.upsert.mock.calls[0]?.[1] as { content: string; title: string };
    const updated = jobs.update.mock.calls[0]?.[1] as { content: string; title: string };
    expect(cached.content).toBe('beforeafter');
    expect(cached.title).toBe('Report');
    expect(updated.content).toBe('beforeafter');
    expect(updated.title).toBe('Report');
  });

  it('leaves text without a NUL character exactly as it was', async () => {
    orchestrator.fetchWithEscalation.mockResolvedValue({
      result: { ...served, title: 'Plain', content: 'plain text' },
      attempts: [],
    });

    await service.fetchPage('user-1', { url: 'https://example.com/report.pdf' });

    const cached = cache.upsert.mock.calls[0]?.[1] as { content: string; title: string };
    expect(cached.content).toBe('plain text');
    expect(cached.title).toBe('Plain');
  });

  it('stores and throws a fixed sentence, never the database error text', async () => {
    cache.upsert.mockRejectedValue(
      new Error('Invalid `prisma.pageCache.upsert()` invocation: Database error. Code: `22021`'),
    );

    const failure = await service
      .fetchPage('user-1', { url: 'https://example.com/report.pdf' })
      .then(() => null)
      .catch((error: unknown) => error as { details: { message: string } });

    expect(failure?.details.message).toBe('It could not be processed.');
    expect(jobs.update).toHaveBeenLastCalledWith(
      'job-1',
      expect.objectContaining({ errorMessage: 'It could not be processed.' }),
    );
  });
});
