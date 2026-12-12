import { describe, expect, it, vi } from 'vitest';

import { ResearchService } from '../../services/research.service';
import { ResearchController } from '../research.controller';
import type { AuthenticatedUser } from '../../../../common/types/auth.types';
import type { ResearchManager } from '../../managers/research.manager';
import type { ResearchRun } from '../../../../generated/prisma';

const RAW = '(data.data ?? []).map is not a function';
const DRIVER =
  'Invalid `prisma.pageCache.upsert()` invocation: Database error. invalid byte sequence';
const user = { id: 'u1' } as AuthenticatedUser;

/** A row as production wrote it before the fixed sentences. */
const oldRun = (): ResearchRun =>
  ({
    id: 'run-1',
    userId: 'u1',
    status: 'FAILED',
    errorMessage: `Provider Firecrawl failed: ${RAW}`,
    bundle: {
      items: [],
      warnings: [
        `Provider Firecrawl failed: ${RAW}`,
        `Fetch failed for https://a.example/x: ${DRIVER}`,
      ],
    },
    trace: [{ phase: 'run.failed', status: 'error', message: RAW }],
  }) as unknown as ResearchRun;

const manager = {
  listRuns: vi.fn(async () => [oldRun()]),
  getRun: vi.fn(async () => oldRun()),
  run: vi.fn(async () => oldRun()),
} as unknown as ResearchManager;
const controller = new ResearchController(new ResearchService(manager));

const expectSafe = (run: ResearchRun): void => {
  const sent = JSON.stringify(run);
  expect(sent).not.toContain('is not a function');
  expect(sent).not.toContain('prisma');
  expect(run.errorMessage).toBe('Provider Firecrawl failed: It could not be processed.');
  expect((run.bundle as { warnings: string[] }).warnings).toEqual([
    'Provider Firecrawl failed: It could not be processed.',
    'Fetch failed for https://a.example/x: It could not be processed.',
  ]);
};

describe('the research runs API never returns old raw error text', () => {
  it('on the list', async () => {
    const [run] = await controller.list(user, '10');
    expectSafe(run as ResearchRun);
  });

  it('on the detail', async () => {
    expectSafe(await controller.getOne(user, 'run-1'));
  });

  it('on a run just started (POST), which used to bypass the safe view', async () => {
    const run = await controller.run(user, { intent: 'x' } as never);
    expectSafe(run);
  });

  it('a row with no error text and no bundle keeps its identity', async () => {
    const clean = {
      id: 'run-2',
      errorMessage: null,
      bundle: {},
      trace: [],
    } as unknown as ResearchRun;
    vi.mocked(manager.getRun).mockResolvedValueOnce(clean);

    await expect(controller.getOne(user, 'run-2')).resolves.toBe(clean);
  });
});

describe('a failed run carries a stable code and a message key, never the stored text', () => {
  const failed = (errorMessage: string): ResearchRun =>
    ({
      id: 'run-3',
      userId: 'u1',
      status: 'FAILED',
      errorMessage,
      bundle: {},
      trace: [],
    }) as unknown as ResearchRun;
  const read = async (errorMessage: string): Promise<Record<string, unknown>> => {
    vi.mocked(manager.getRun).mockResolvedValueOnce(failed(errorMessage));
    return (await controller.getOne(user, 'run-3')) as unknown as Record<string, unknown>;
  };

  it.each([
    [RAW, 'UNKNOWN', 'It could not be processed.'],
    [DRIVER, 'UNKNOWN', 'It could not be processed.'],
    [
      `Provider Firecrawl failed: ${RAW}`,
      'PROVIDER_FAILED',
      'Provider Firecrawl failed: It could not be processed.',
    ],
    ['getaddrinfo ENOTFOUND db.internal', 'UNREACHABLE', 'It could not be reached.'],
    ['request timed out after 30000ms', 'TIMEOUT', 'It did not answer in time.'],
    ['HTTP 404 from upstream', 'HTTP_ERROR', 'The server answered HTTP 404.'],
    ['CAPTCHA wall', 'HUMAN_CHECK', 'The site asked for a human check.'],
  ])('%s -> %s', async (stored, code, sentence) => {
    const run = await read(stored);

    expect(run['errorCode']).toBe(code);
    expect(run['errorMessageKey']).toBe(`research.runError.${code}`);
    expect(run['errorMessage']).toBe(sentence);
    expect(JSON.stringify(run)).not.toContain('db.internal');
    expect(JSON.stringify(run)).not.toContain('is not a function');
  });

  it('a plan refusal keeps its code and sentence', async () => {
    const run = await read('The web search allowance of your plan does not cover this search.');

    expect(run['errorCode']).toBe('PLAN_ALLOWANCE');
  });

  it('a run with no error has neither field', async () => {
    vi.mocked(manager.getRun).mockResolvedValueOnce({
      id: 'run-4',
      errorMessage: null,
      bundle: {},
      trace: [],
    } as unknown as ResearchRun);

    const run = (await controller.getOne(user, 'run-4')) as unknown as Record<string, unknown>;

    expect(run).not.toHaveProperty('errorCode');
    expect(run).not.toHaveProperty('errorMessageKey');
  });
});
