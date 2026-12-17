import { FreeSourceRateLimitedError } from '../errors/free-source-rate-limited.error';
import { FreeSourceId } from '../enums/free-source-id.enum';
import { FreeDiscoveryService } from '../services/free-discovery.service';
import type { CachedSettingsReader } from '@claw/shared-settings';
import type {
  FreeSourceAdapter,
  FreeSourceHit,
  FreeSourceRequest,
} from '../types/free-discovery.types';

vi.mock('../../../app/config/app.config', () => ({ AppConfig: { get: vi.fn() } }));

type Stub = FreeSourceAdapter & { search: ReturnType<typeof vi.fn> };

function stub(
  id: FreeSourceId,
  behaviour: (request: FreeSourceRequest) => Promise<FreeSourceHit[]>,
): Stub {
  return {
    id,
    isReady: vi.fn().mockReturnValue(true),
    search: vi.fn(behaviour),
  } as unknown as Stub;
}

const hit = (url: string): FreeSourceHit => ({
  url,
  title: 'T',
  snippet: 'S',
  publishedAt: null,
  language: null,
});

/** A reader that turns every pacing gap to 0 ms and applies overrides by key. */
function reader(overrides: Record<string, unknown> = {}): CachedSettingsReader {
  return {
    get: (definition: { key: string; default: unknown }) =>
      definition.key.endsWith('MinIntervalMs')
        ? 0
        : (overrides[definition.key] ?? definition.default),
  } as unknown as CachedSettingsReader;
}

function build(adapters: Stub[], settings?: CachedSettingsReader): FreeDiscoveryService {
  const byId = (id: FreeSourceId): Stub =>
    adapters.find((adapter) => adapter.id === id) ?? stub(id, () => Promise.resolve([]));
  return new FreeDiscoveryService(
    byId(FreeSourceId.GDELT) as never,
    byId(FreeSourceId.MARGINALIA) as never,
    byId(FreeSourceId.COMMON_CRAWL) as never,
    byId(FreeSourceId.WAYBACK) as never,
    settings ?? reader(),
  );
}

const request = {
  queries: [{ query: 'solar power', language: 'fr', country: 'FR' }],
  seedHosts: ['example.org'],
};

describe('FreeDiscoveryService', () => {
  it('asks every source, marks each hit with its source and query, and passes the planner language and country', async () => {
    const gdelt = stub(FreeSourceId.GDELT, () => Promise.resolve([hit('https://a.example.org/1')]));
    const marginalia = stub(FreeSourceId.MARGINALIA, () =>
      Promise.resolve([hit('https://b.example.org/2')]),
    );
    const outcome = await build([gdelt, marginalia]).search(request);
    expect(outcome.used.sort()).toEqual([FreeSourceId.GDELT, FreeSourceId.MARGINALIA].sort());
    expect(outcome.hits.map((entry) => [entry.source, entry.query, entry.country])).toEqual(
      expect.arrayContaining([
        [FreeSourceId.GDELT, 'solar power', 'FR'],
        [FreeSourceId.MARGINALIA, 'solar power', 'FR'],
      ]),
    );
    expect(gdelt.search.mock.calls[0]?.[0]).toMatchObject({ language: 'fr', country: 'FR' });
  });

  it('skips a switched-off source and a source that is not ready, without a call', async () => {
    const gdelt = stub(FreeSourceId.GDELT, () => Promise.resolve([hit('https://a.example.org/1')]));
    const marginalia = stub(FreeSourceId.MARGINALIA, () =>
      Promise.resolve([hit('https://b.example.org/2')]),
    );
    (marginalia.isReady as ReturnType<typeof vi.fn>).mockReturnValue(false);
    const outcome = await build(
      [gdelt, marginalia],
      reader({ 'research.deepFree.gdeltEnabled': false }),
    ).search(request);
    expect(gdelt.search).not.toHaveBeenCalled();
    expect(marginalia.search).not.toHaveBeenCalled();
    expect(outcome).toEqual({ hits: [], used: [], failed: [] });
  });

  it('never throws: a failing, down or hostile source is left out and the others still answer', async () => {
    const down = stub(FreeSourceId.GDELT, () =>
      Promise.reject(new Error('GDELT answered HTTP 504')),
    );
    const hostile = stub(FreeSourceId.WAYBACK, () =>
      Promise.resolve([hit('http://169.254.169.254/latest'), hit('javascript:alert(1)')]),
    );
    const good = stub(FreeSourceId.COMMON_CRAWL, () =>
      Promise.resolve([hit('https://c.example.org/3')]),
    );
    const outcome = await build([down, hostile, good]).search(request);
    expect(outcome.failed).toEqual([FreeSourceId.GDELT]);
    expect(outcome.hits.map((entry) => entry.url)).toEqual(['https://c.example.org/3']);
  });

  it('sets a rate-limited source aside for the next calls and keeps the others', async () => {
    const limited = stub(FreeSourceId.GDELT, () =>
      Promise.reject(new FreeSourceRateLimitedError('GDELT')),
    );
    const good = stub(FreeSourceId.MARGINALIA, () =>
      Promise.resolve([hit('https://b.example.org/2')]),
    );
    const service = build([limited, good]);
    const first = await service.search(request);
    expect(first.failed).toEqual([FreeSourceId.GDELT]);
    await service.search(request);
    expect(limited.search).toHaveBeenCalledTimes(1);
    expect(good.search).toHaveBeenCalledTimes(2);
  });

  it('asks only as many queries as the setting allows and waits its published gap between calls', async () => {
    vi.useFakeTimers();
    try {
      const turns: number[] = [];
      const gdelt = stub(FreeSourceId.GDELT, async (req) => {
        await req.beforeCall();
        turns.push(Date.now());
        return [];
      });
      const gapped = {
        get: (definition: { key: string; default: unknown }) => {
          if (definition.key === 'research.deepFree.queriesPerSlice') {
            return 2;
          }
          return definition.key === 'research.deepFree.gdeltMinIntervalMs'
            ? 5500
            : definition.default;
        },
      } as unknown as CachedSettingsReader;
      const promise = build([gdelt], gapped).search({
        queries: [
          { query: 'one', language: null, country: null },
          { query: 'two', language: null, country: null },
          { query: 'three', language: null, country: null },
        ],
        seedHosts: [],
      });
      await vi.advanceTimersByTimeAsync(5499);
      expect(turns).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(2);
      await promise;
      expect(turns).toHaveLength(2);
      expect((turns[1] ?? 0) - (turns[0] ?? 0)).toBeGreaterThanOrEqual(5500);
      expect(gdelt.search).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('serves the registry defaults when the settings reader throws', async () => {
    const broken = {
      get: () => {
        throw new Error('table blinked');
      },
    } as unknown as CachedSettingsReader;
    const gdelt = stub(FreeSourceId.GDELT, () => Promise.resolve([hit('https://a.example.org/1')]));
    const outcome = await build([gdelt], broken).search(request);
    expect(outcome.used).toEqual([FreeSourceId.GDELT]);
  });
});
