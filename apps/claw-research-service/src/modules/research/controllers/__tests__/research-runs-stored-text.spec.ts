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
} as unknown as ResearchManager;
const controller = new ResearchController(manager, new ResearchService(manager));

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
