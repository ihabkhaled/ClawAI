import { describe, expect, it, vi } from 'vitest';

import { PlatformContentKind } from '../../enums/platform-content-kind.enum';
import { PlatformContentFallbackService } from '../platform-content-fallback.service';

const match = {
  platform: 'YouTube',
  canonicalUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
  kind: PlatformContentKind.VIDEO,
  params: {},
};
const signal = new AbortController().signal;

function build(responses: Record<string, unknown>, results: unknown[] = []) {
  const urls: string[] = [];
  const fetcher = {
    createContext: (_signal: AbortSignal, hosts: readonly string[]) => ({
      signal,
      fetchPublic: async (url: string) => {
        urls.push(url);
        expect(hosts).toContain(new URL(url).hostname);
        const key = Object.keys(responses).find((k) => url.includes(k));
        return key === undefined
          ? { blocked: true, reason: 'not-found', message: 'x' }
          : { text: responses[key], url };
      },
    }),
  };
  const search = { execute: vi.fn(async () => ({ results })) };
  return {
    service: new PlatformContentFallbackService(fetcher as never, search as never),
    urls,
    search,
  };
}

describe('PlatformContentFallbackService', () => {
  it('archived: Wayback availability then the raw snapshot, labelled with its date', async () => {
    const { service, urls } = build({
      'archive.org/wayback/available': JSON.stringify({
        archived_snapshots: {
          closest: {
            available: true,
            status: '200',
            timestamp: '20200101120000',
            url: 'http://web.archive.org/web/20200101120000/https://www.youtube.com/watch?v=dQw4w9WgXcQ',
          },
        },
      }),
      'web.archive.org/web/20200101120000id_':
        '<html><head><title>Old title</title></head><body><p>Old words here.</p></body></html>',
    });
    const record = await service.archived(match, signal);
    expect(record).toMatchObject({ provenance: 'archived', title: 'Old title' });
    expect(record?.warnings[0]).toContain('2020-01-01');
    expect(urls[1]).toContain('20200101120000id_');
  });

  it('archived: no snapshot -> null', async () => {
    const { service } = build({
      'archive.org/wayback/available': JSON.stringify({ archived_snapshots: {} }),
    });
    expect(await service.archived(match, signal)).toBeNull();
  });

  it('snippet: the search hit on the same host, labelled snippet', async () => {
    const { service, search } = build({}, [
      { url: 'https://other.example/a', title: 'other', snippet: 'no', publishedAt: null },
      {
        url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        title: 'Real',
        snippet: 'About the video',
        publishedAt: null,
      },
    ]);
    const record = await service.snippet('u1', match, 5000);
    expect(record).toMatchObject({
      provenance: 'snippet',
      title: 'Real',
      caption: 'About the video',
    });
    expect(search.execute).toHaveBeenCalledWith(
      'u1',
      expect.objectContaining({ query: match.canonicalUrl }),
    );
  });

  it('snippet: no hit, or a search that throws -> null', async () => {
    expect(await build({}, []).service.snippet('u1', match, 5000)).toBeNull();
    const { service, search } = build({});
    search.execute.mockRejectedValue(new Error('no provider'));
    expect(await service.snippet('u1', match, 5000)).toBeNull();
  });

  it('snippet: a search that never answers is left behind when the time is up', async () => {
    const { service, search } = build({});
    search.execute.mockReturnValue(new Promise(() => {}));
    expect(await service.snippet('u1', match, 20)).toBeNull();
  });

  it('snippet: with no time left no search is started', async () => {
    const { service, search } = build({});
    expect(await service.snippet('u1', match, 0)).toBeNull();
    expect(search.execute).not.toHaveBeenCalled();
  });
});
