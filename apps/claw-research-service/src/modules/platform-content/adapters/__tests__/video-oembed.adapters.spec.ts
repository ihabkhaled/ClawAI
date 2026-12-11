import { describe, expect, it, vi } from 'vitest';

import { PlatformContentBlockedReason } from '../../enums/platform-content-blocked-reason.enum';
import { PlatformContentProvenance } from '../../enums/platform-content-provenance.enum';
import type {
  PlatformContentContext,
  PlatformContentReadResult,
} from '../../types/platform-content.types';
import { findAdapter } from '../../utilities/find-adapter.utility';
import { VIDEO_OEMBED_ADAPTERS } from '../video-oembed.adapters';

const FIXTURES: Record<string, unknown> = {
  youtube: {
    title: 'Rick Astley - Never Gonna Give You Up',
    author_name: 'Rick Astley',
    thumbnail_url: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    html: '<iframe></iframe>',
  },
  vimeo: {
    title: 'Drive',
    author_name: 'Filmmaker',
    description: 'A short film.',
    upload_date: '2013-11-19 10:00:00',
    thumbnail_url: 'https://i.vimeocdn.com/video/1.jpg',
  },
  tiktok: { html: '<blockquote></blockquote>', thumbnail_url: 'https://p16.tiktokcdn.com/a.jpg' },
  x: {
    author_name: 'jack',
    html: '<blockquote class="twitter-tweet"><p lang="en" dir="ltr">just setting up my twttr</p>&mdash; jack (@jack) <a href="https://twitter.com/jack/status/20?ref_src=twsrc%5Etfw">March 21, 2006</a></blockquote>',
  },
  spotify: { title: 'Song', thumbnail_url: 'https://i.scdn.co/image/a' },
};

function ctxReturning(body: string, seen: string[]): PlatformContentContext {
  return {
    signal: new AbortController().signal,
    fetchPublic: vi.fn(async (url: string) => {
      seen.push(url);
      return { text: body, url };
    }),
  };
}

async function readUrl(
  raw: string,
  body: string,
  seen: string[] = [],
): Promise<PlatformContentReadResult> {
  const found = findAdapter(VIDEO_OEMBED_ADAPTERS, new URL(raw));
  if (found === null) {
    throw new Error('no adapter');
  }
  return found.adapter.read(found.match, ctxReturning(body, seen));
}

describe('video oEmbed adapters', () => {
  it('parses YouTube: title, author, thumbnail, live, from the fixed host', async () => {
    const seen: string[] = [];
    const result = await readUrl(
      'https://youtu.be/dQw4w9WgXcQ',
      JSON.stringify(FIXTURES['youtube']),
      seen,
    );
    expect(result).toMatchObject({
      platform: 'YouTube',
      kind: 'video',
      title: 'Rick Astley - Never Gonna Give You Up',
      author: 'Rick Astley',
      thumbnailUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
      provenance: PlatformContentProvenance.LIVE,
      warnings: [],
    });
    expect(new URL(seen[0] ?? '').hostname).toBe('www.youtube.com');
    expect(result).not.toHaveProperty('transcript');
  });

  it('parses Vimeo: description as caption and the upload date', async () => {
    const result = await readUrl('https://vimeo.com/76979871', JSON.stringify(FIXTURES['vimeo']));
    expect(result).toMatchObject({
      caption: 'A short film.',
      publishedAt: '2013-11-19T10:00:00.000Z',
    });
  });

  it('TikTok gives no title or author: it says so', async () => {
    const result = await readUrl(
      'https://www.tiktok.com/@scout2015/video/6718335390845095173',
      JSON.stringify(FIXTURES['tiktok']),
    );
    expect(result).toMatchObject({ warnings: ['title and author unavailable'] });
    expect(result).not.toHaveProperty('title');
  });

  it('X: tweet text and date come from the blockquote', async () => {
    const result = await readUrl('https://x.com/jack/status/20', JSON.stringify(FIXTURES['x']));
    expect(result).toMatchObject({
      kind: 'post',
      author: 'jack',
      caption: 'just setting up my twttr',
      publishedAt: '2006-03-21T00:00:00.000Z',
    });
  });

  it('Spotify: title only, still a live record', async () => {
    const result = await readUrl(
      'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT',
      JSON.stringify(FIXTURES['spotify']),
    );
    expect(result).toMatchObject({ kind: 'audio', title: 'Song', warnings: [] });
  });

  it('a body that is not JSON (Dailymotion "Invalid video URL") is not-found', async () => {
    const result = await readUrl('https://www.dailymotion.com/video/x2m8jpp', 'Invalid video URL');
    expect(result).toMatchObject({ blocked: true, reason: PlatformContentBlockedReason.NOT_FOUND });
  });

  it('a block from the fetch layer passes through untouched', async () => {
    const found = findAdapter(VIDEO_OEMBED_ADAPTERS, new URL('https://vimeo.com/1'));
    if (found === null) {
      throw new Error('no adapter');
    }
    const block = {
      blocked: true as const,
      reason: PlatformContentBlockedReason.RATE_LIMITED,
      message: 'slow down',
    };
    const ctx: PlatformContentContext = {
      signal: new AbortController().signal,
      fetchPublic: async () => block,
    };
    expect(await found.adapter.read(found.match, ctx)).toBe(block);
  });

  it('only Vimeo and Dailymotion read captions; every other one keeps its one fixed host', () => {
    for (const adapter of VIDEO_OEMBED_ADAPTERS) {
      const captions = ['oembed-vimeo', 'oembed-dailymotion'].includes(adapter.id);
      expect(adapter.capabilities?.transcript).toBe(captions);
      expect(adapter.hosts.length > 1).toBe(captions);
    }
  });
});
