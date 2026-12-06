import { describe, expect, it } from 'vitest';

import { PLATFORM_CONTENT_ADAPTER_LIST } from '../../adapters';
import { findAdapter } from '../find-adapter.utility';

const idOf = (raw: string): string | null =>
  findAdapter(PLATFORM_CONTENT_ADAPTER_LIST, new URL(raw))?.adapter.id ?? null;
const canonical = (raw: string): string | null =>
  findAdapter(PLATFORM_CONTENT_ADAPTER_LIST, new URL(raw))?.match.canonicalUrl ?? null;

const YT = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';

describe('oEmbed url matching', () => {
  it.each([
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=5', 'oembed-youtube', YT],
    ['https://youtu.be/dQw4w9WgXcQ?si=x', 'oembed-youtube', YT],
    ['https://m.youtube.com/shorts/dQw4w9WgXcQ', 'oembed-youtube', YT],
    ['https://vimeo.com/76979871', 'oembed-vimeo', 'https://vimeo.com/76979871'],
    ['https://player.vimeo.com/video/76979871?h=abc', 'oembed-vimeo', 'https://vimeo.com/76979871'],
    [
      'https://www.dailymotion.com/video/x2m8jpp',
      'oembed-dailymotion',
      'https://www.dailymotion.com/video/x2m8jpp',
    ],
    ['https://dai.ly/x2m8jpp', 'oembed-dailymotion', 'https://www.dailymotion.com/video/x2m8jpp'],
    [
      'https://www.tiktok.com/@scout2015/video/6718335390845095173?lang=en',
      'oembed-tiktok',
      'https://www.tiktok.com/@scout2015/video/6718335390845095173',
    ],
    [
      'https://www.pinterest.com/pin/99360735500167749/',
      'oembed-pinterest',
      'https://www.pinterest.com/pin/99360735500167749/',
    ],
    [
      'https://soundcloud.com/forss/flickermood',
      'oembed-soundcloud',
      'https://soundcloud.com/forss/flickermood',
    ],
    [
      'https://open.spotify.com/intl-de/track/4cOdK2wGLETKBW3PvgPWqT?si=1',
      'oembed-spotify',
      'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT',
    ],
    [
      'https://www.flickr.com/photos/bees/2362225867/',
      'oembed-flickr',
      'https://www.flickr.com/photos/bees/2362225867/',
    ],
    [
      'https://giphy.com/gifs/cat-kitten-3o7btPCcdNniyf0ArS',
      'oembed-giphy',
      'https://giphy.com/gifs/cat-kitten-3o7btPCcdNniyf0ArS',
    ],
    ['https://x.com/jack/status/20?s=20', 'oembed-x', 'https://twitter.com/jack/status/20'],
    ['https://twitter.com/jack/status/20', 'oembed-x', 'https://twitter.com/jack/status/20'],
    [
      'https://staff.tumblr.com/post/123456789/some-slug',
      'oembed-tumblr',
      'https://staff.tumblr.com/post/123456789',
    ],
  ])('%s -> %s', (raw, id, url) => {
    expect(idOf(raw)).toBe(id);
    expect(canonical(raw)).toBe(url);
  });

  it.each([
    'https://www.youtube.com/channel/UCabc',
    'https://www.youtube.com/watch?v=short',
    'https://vimeo.com/channels/staffpicks',
    'https://www.tiktok.com/@scout2015',
    'https://soundcloud.com/discover/sets',
    'https://open.spotify.com/user/someone',
    'https://x.com/jack',
    'https://evil.example/watch?v=dQw4w9WgXcQ',
    'https://www.youtube.com.evil.example/watch?v=dQw4w9WgXcQ',
    'https://notyoutube.com/watch?v=dQw4w9WgXcQ',
  ])('does not match %s', (raw) => {
    expect(idOf(raw)).toBeNull();
  });

  it('every adapter id is unique and every fetch host is lower case', () => {
    const ids = PLATFORM_CONTENT_ADAPTER_LIST.map((adapter) => adapter.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const adapter of PLATFORM_CONTENT_ADAPTER_LIST) {
      for (const host of adapter.hosts) {
        expect(host).toBe(host.toLowerCase());
      }
    }
  });
});
