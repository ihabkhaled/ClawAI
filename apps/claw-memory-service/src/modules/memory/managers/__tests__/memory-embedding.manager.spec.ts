import { vi } from 'vitest';
import { MEMORY_EMBED_MAX_IN_FLIGHT } from '../../constants/memory-embedding.constants';
import { MemoryEmbeddingManager } from '../memory-embedding.manager';

const fetchEmbedding = vi.hoisted(() => vi.fn());
vi.mock('../../../embeddings/utilities/ollama-embeddings.utility', () => ({ fetchEmbedding }));

/** A burst of fire-and-forget embeds (a 1,000-row import) must not become a burst of Ollama calls. */
describe('MemoryEmbeddingManager.embedOne concurrency', () => {
  afterEach(() => {
    fetchEmbedding.mockReset();
  });

  it('never has more than the cap in flight, and still embeds every row', async () => {
    let inFlight = 0;
    let peak = 0;
    const releases: Array<() => void> = [];
    fetchEmbedding.mockImplementation(async () => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await new Promise<void>((resolve) => releases.push(resolve));
      inFlight -= 1;
      return [0.1];
    });
    const upsertEmbedding = vi.fn().mockResolvedValue(undefined);
    const manager = new MemoryEmbeddingManager({ upsertEmbedding } as never);

    const total = 25;
    const done = Array.from({ length: total }, (_, i) => manager.embedOne(`m${String(i)}`, 'text'));
    await vi.waitFor(() => {
      expect(releases.length).toBe(MEMORY_EMBED_MAX_IN_FLIGHT);
    });
    expect(peak).toBe(MEMORY_EMBED_MAX_IN_FLIGHT);

    // Release one at a time until all are processed.
    const releaseNth = async (n: number): Promise<void> => {
      await vi.waitFor(() => {
        expect(releases.length).toBeGreaterThan(n);
      });
      releases[n]?.();
    };
    for (let n = 0; n < total; n += 1) await releaseNth(n);
    expect(await Promise.all(done)).toEqual(Array.from({ length: total }, () => true));
    expect(peak).toBeLessThanOrEqual(MEMORY_EMBED_MAX_IN_FLIGHT);
    expect(upsertEmbedding).toHaveBeenCalledTimes(total);
  });

  it('frees the slot when an embed fails, so the queue keeps moving', async () => {
    fetchEmbedding.mockRejectedValue(new Error('ollama down'));
    const manager = new MemoryEmbeddingManager({ upsertEmbedding: vi.fn() } as never);
    const results = await Promise.all(
      Array.from({ length: MEMORY_EMBED_MAX_IN_FLIGHT * 3 }, (_, i) =>
        manager.embedOne(`m${String(i)}`, 'text'),
      ),
    );
    expect(results.every((ok) => !ok)).toBe(true);
    expect(fetchEmbedding).toHaveBeenCalledTimes(MEMORY_EMBED_MAX_IN_FLIGHT * 3);
  });

  it('skips blank content without taking a slot', async () => {
    const manager = new MemoryEmbeddingManager({ upsertEmbedding: vi.fn() } as never);
    expect(await manager.embedOne('m', '   ')).toBe(false);
    expect(fetchEmbedding).not.toHaveBeenCalled();
  });
});
