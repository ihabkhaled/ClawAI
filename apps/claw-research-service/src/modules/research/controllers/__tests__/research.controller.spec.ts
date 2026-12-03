import { describe, expect, it, type Mock, vi } from 'vitest';

import { RESEARCH_RUN_LIST_SNIPPET_MAX_CHARS } from '../../constants/research-run-list.constants';
import { ResearchService } from '../../services/research.service';
import { ResearchController } from '../research.controller';
import type { AuthenticatedUser } from '../../../../common/types/auth.types';
import type { ResearchManager } from '../../managers/research.manager';
import type { ResearchRun } from '../../../../generated/prisma';

const FULL = 'p'.repeat(6_000);
const STRUCTURED = { paragraphs: Array.from({ length: 40 }, () => FULL.slice(0, 500)) };
const user = { id: 'u1' } as AuthenticatedUser;

const storedRun = (): ResearchRun =>
  ({
    id: 'run-1',
    userId: 'u1',
    status: 'COMPLETED',
    bundle: {
      items: [{ id: 'e1', url: 'https://example.org/a', snippet: FULL, structured: STRUCTURED }],
    },
    trace: [],
  }) as unknown as ResearchRun;

const build = (): {
  controller: ResearchController;
  manager: { listRuns: Mock };
} => {
  const manager = {
    listRuns: vi.fn(async () => [storedRun()]),
    getRun: vi.fn(async () => storedRun()),
    run: vi.fn(),
  };
  const asManager = manager as unknown as ResearchManager;
  return { controller: new ResearchController(asManager, new ResearchService(asManager)), manager };
};

const snippetOf = (run: ResearchRun): string =>
  (run.bundle as { items: Array<{ snippet: string }> }).items[0]?.snippet ?? '';

describe('ResearchController runs list and detail', () => {
  it('the list sends bounded snippets with the truncated flag', async () => {
    const { controller, manager } = build();
    const [run] = await controller.list(user, '30');
    expect(manager.listRuns).toHaveBeenCalledWith('u1', 30);
    expect(snippetOf(run as ResearchRun)).toHaveLength(RESEARCH_RUN_LIST_SNIPPET_MAX_CHARS);
    expect(
      (run?.bundle as { items: Array<{ snippetTruncated?: boolean }> }).items[0]?.snippetTruncated,
    ).toBe(true);
  });

  it('the detail route still sends the whole snippet', async () => {
    const { controller } = build();
    const run = await controller.getOne(user, 'run-1');
    expect(snippetOf(run)).toBe(FULL);
    expect((run.bundle as { items: Array<Record<string, unknown>> }).items[0]).not.toHaveProperty(
      'snippetTruncated',
    );
  });

  it('the list leaves out the structured data and is much smaller than the stored run', async () => {
    const { controller } = build();
    const [run] = await controller.list(user, '30');
    expect((run?.bundle as { items: Array<Record<string, unknown>> }).items[0]).not.toHaveProperty(
      'structured',
    );
    expect(JSON.stringify(run).length).toBeLessThan(JSON.stringify(storedRun()).length / 10);
  });

  it('the detail route still sends the structured data, also after a list read', async () => {
    const { controller } = build();
    await controller.list(user, '30');
    const run = await controller.getOne(user, 'run-1');
    expect(
      (run.bundle as { items: Array<Record<string, unknown>> }).items[0]?.['structured'],
    ).toEqual(STRUCTURED);
  });

  it('keeps the default and the bounds of the limit', async () => {
    const { controller, manager } = build();
    await controller.list(user);
    await controller.list(user, '101');
    await controller.list(user, 'abc');
    expect(manager.listRuns.mock.calls.map((call) => call[1])).toEqual([20, 20, 20]);
  });
});
