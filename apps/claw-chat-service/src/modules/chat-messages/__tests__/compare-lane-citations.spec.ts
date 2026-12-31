import { describe, expect, it, vi } from 'vitest';

import { AppConfig } from '../../../app/config/app.config';
import { ResearchMode } from '../../../common/enums/research-mode.enum';
import { ParallelExecutionManager } from '../managers/parallel-execution.manager';
import type { ParallelModelResponse } from '../types/parallel.types';

// Source number links in Compare (ADR-348): every stored lane carries the run's numbered sources, or its
// [n] marks have nothing to link to.

vi.spyOn(AppConfig, 'get').mockReturnValue({
  OLLAMA_GENERATE_TIMEOUT_MS: 1000,
} as ReturnType<typeof AppConfig.get>);

type StoredRow = { content: string; metadata: Record<string, unknown> };
type Store = (...args: unknown[]) => Promise<void>;

async function storeLane(lane: Partial<ParallelModelResponse>): Promise<StoredRow> {
  const create = vi.fn().mockResolvedValue({ id: 'msg-1' });
  const manager = new ParallelExecutionManager(
    {} as never,
    {} as never,
    {} as never,
    { create } as never,
    {} as never,
    {} as never,
    { recordForMessage: vi.fn(), record: vi.fn() } as never,
  );
  await (manager as unknown as { storeAssistantMessages: Store }).storeAssistantMessages.call(
    manager,
    'user-1',
    'thread-1',
    'group-1',
    [{ provider: 'GEMINI', model: 'm', status: 'completed', latencyMs: 1, ...lane }],
  );
  return create.mock.calls[0]?.[0] as StoredRow;
}

describe('a stored Compare lane', () => {
  it('keeps the numbered sources and links its marks', async () => {
    const row = await storeLane({
      content: 'It rose 【1】.',
      researchTranscript: {
        mode: ResearchMode.SEARCH,
        query: 'q',
        sources: [{ title: 'A', url: 'https://a.example', snippet: 's' }],
        latencyMs: 1,
        warnings: [],
        searchRequestCount: 1,
        fetchRequestCount: 0,
        pagesRead: 0,
        linksFound: 1,
      },
    });

    expect(row.content).toBe('It rose [1].');
    expect(row.metadata['citations']).toEqual([
      { index: 1, title: 'A', url: 'https://a.example', snippet: 's' },
    ]);
  });

  it('stores no list and leaves the text alone without research', async () => {
    const row = await storeLane({ content: 'It rose 【1】.' });

    expect(row.content).toBe('It rose 【1】.');
    expect(row.metadata).not.toHaveProperty('citations');
  });
});
