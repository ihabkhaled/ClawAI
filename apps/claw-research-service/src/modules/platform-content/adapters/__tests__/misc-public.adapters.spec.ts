import { describe, expect, it, vi } from 'vitest';

import { PlatformContentBlockedReason } from '../../enums/platform-content-blocked-reason.enum';
import { PlatformContentKind } from '../../enums/platform-content-kind.enum';
import { PlatformContentProvenance } from '../../enums/platform-content-provenance.enum';
import type {
  PlatformContentAdapter,
  PlatformContentContext,
  PlatformContentReadResult,
} from '../../types/platform-content.types';
import { findAdapter } from '../../utilities/find-adapter.utility';
import { stripWaybackToolbar } from '../misc-og-page.adapters';
import { MISC_PUBLIC_ADAPTERS } from '../misc-public.adapters';

function ctxFor(
  adapter: PlatformContentAdapter,
  body: string,
  seen: string[],
): PlatformContentContext {
  const allowed = new Set(adapter.hosts);
  return {
    signal: new AbortController().signal,
    fetchPublic: vi.fn(async (url: string) => {
      seen.push(url);
      if (!allowed.has(new URL(url).hostname)) {
        throw new Error(`host outside hosts: ${url}`);
      }
      return { text: body, url };
    }),
  };
}

async function readUrl(
  raw: string,
  body: string,
): Promise<{ result: PlatformContentReadResult; seen: string[]; adapterId: string }> {
  const found = findAdapter(MISC_PUBLIC_ADAPTERS, new URL(raw));
  if (found === null) {
    throw new Error(`no adapter for ${raw}`);
  }
  const seen: string[] = [];
  const result = await found.adapter.read(found.match, ctxFor(found.adapter, body, seen));
  return { result, seen, adapterId: found.adapter.id };
}

const MATCHING: ReadonlyArray<readonly [string, string]> = [
  ['https://imgur.com/gallery/aSoZpDx', 'misc-imgur'],
  ['https://imgur.com/a/AbC123x', 'misc-imgur'],
  ['https://i.imgur.com/aSoZpDx.jpg', 'misc-imgur'],
  ['https://unsplash.com/photos/Siuwr3uCir0', 'misc-unsplash'],
  ['https://discord.gg/discord-developers', 'misc-discord-invite'],
  ['https://discord.com/invite/discord-developers', 'misc-discord-invite'],
  ['https://www.dailymotion.com/video/x2m8jpp', 'misc-dailymotion-api'],
  ['https://dai.ly/x2m8jpp', 'misc-dailymotion-api'],
  ['https://rutube.ru/video/0123456789abcdef0123456789abcdef/', 'misc-rutube'],
  ['https://odysee.com/@Odysee:8/odysee-welcome:6', 'misc-odysee'],
  ['https://vk.com/video-12345_678', 'misc-vk-video'],
  ['https://web.archive.org/web/20200101000000/https://example.com/a?b=1', 'misc-wayback-page'],
  ['https://archive.org/details/nasa', 'misc-archive-item'],
];

const NOT_MATCHING: readonly string[] = [
  'https://imgur.com.evil.example/gallery/aSoZpDx',
  'https://notimgur.com/gallery/aSoZpDx',
  'https://imgur.com/',
  'https://unsplash.com.evil.example/photos/Siuwr3uCir0',
  'https://images.unsplash.com/photos/Siuwr3uCir0',
  'https://unsplash.com/s/photos/beach',
  'https://discord.gg.evil.example/abc',
  'https://evildiscord.com/invite/abc',
  'https://discord.com/channels/1/2',
  'https://rutube.ru.evil.example/video/0123456789abcdef0123456789abcdef/',
  'https://rutube.ru/video/short/',
  'https://odysee.com.evil.example/@a:1/b:2',
  'https://odysee.com/@a:1',
  'https://vk.com.evil.example/video-1_2',
  'https://vk.com/id123',
  'https://web.archive.org.evil.example/web/2020/https://example.com/',
  'https://web.archive.org/web/2020/https://archive.org/details/x',
  'https://web.archive.org/save/https://example.com/',
  'https://archive.org.evil.example/details/nasa',
  'https://archive.org/search?query=a',
];

describe('misc public adapters: match', () => {
  it.each(MATCHING)('%s is matched by %s', (raw, id) => {
    const found = findAdapter(MISC_PUBLIC_ADAPTERS, new URL(raw));
    expect(found?.adapter.id).toBe(id);
  });

  it.each(NOT_MATCHING)('%s is not matched', (raw) => {
    expect(findAdapter(MISC_PUBLIC_ADAPTERS, new URL(raw))).toBeNull();
  });

  it('has unique ids and every host is lower case', () => {
    const ids = MISC_PUBLIC_ADAPTERS.map((adapter) => adapter.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const adapter of MISC_PUBLIC_ADAPTERS) {
      for (const host of adapter.hosts) {
        expect(host).toBe(host.toLowerCase());
      }
    }
  });
});

describe('misc public adapters: read', () => {
  it('reads Unsplash Open Graph data as an image with notes and author', async () => {
    const html =
      '<meta property="og:title" content="Photo by Maarten van den Heuvel on Unsplash"/>' +
      '<meta property="og:description" content="Download this free HD photo of beach, travel &amp; sea"/>' +
      '<meta property="og:image" content="https://images.unsplash.com/photo-1?w=1200&amp;q=60"/>';
    const { result, seen } = await readUrl('https://unsplash.com/photos/Siuwr3uCir0', html);
    expect(seen).toEqual(['https://unsplash.com/photos/Siuwr3uCir0']);
    expect(result).toMatchObject({
      kind: PlatformContentKind.IMAGE,
      author: 'Maarten van den Heuvel',
      provenance: PlatformContentProvenance.LIVE,
      imageNotes: ['Download this free HD photo of beach, travel & sea'],
      thumbnailUrl: 'https://images.unsplash.com/photo-1?w=1200&q=60',
    });
  });

  it('answers js-only for the Imgur script shell and for its generic slogan', async () => {
    const shell = '<meta property="og:site_name" content="Imgur"/><title>Imgur</title>';
    const { result } = await readUrl('https://imgur.com/gallery/aSoZpDx', shell);
    expect(result).toMatchObject({ blocked: true, reason: PlatformContentBlockedReason.JS_ONLY });
    const slogan =
      '<meta property="og:description" content="Imgur is home to the web&#39;s most popular image content"/>';
    const second = await readUrl('https://imgur.com/a/AbC123x', slogan);
    expect(second.result).toMatchObject({
      blocked: true,
      reason: PlatformContentBlockedReason.JS_ONLY,
    });
  });

  it('reads an Imgur page that does carry Open Graph text', async () => {
    const html =
      '<meta property="og:title" content="A cat"/><meta content="Sleeping" property="og:description"/>';
    const { result } = await readUrl('https://imgur.com/gallery/aSoZpDx', html);
    expect(result).toMatchObject({ title: 'A cat', caption: 'Sleeping', imageNotes: ['Sleeping'] });
  });

  it('reads a Discord invite: name, description, counts, honest warning', async () => {
    const body = JSON.stringify({
      guild: { name: 'Discord Developers', description: 'Official home.' },
      approximate_member_count: 313551,
      approximate_presence_count: 80823,
      channel: { name: 'rules' },
    });
    const { result, seen } = await readUrl('https://discord.gg/discord-developers', body);
    expect(seen).toEqual([
      'https://discord.com/api/v9/invites/discord-developers?with_counts=true',
    ]);
    expect(result).toMatchObject({
      title: 'Discord Developers',
      caption: 'Official home.\nApproximate counts: 313551 members, 80823 online.',
      warnings: ['invite metadata only'],
      kind: PlatformContentKind.ARTICLE,
    });
  });

  it('treats a Discord answer with no guild as not found', async () => {
    const { result } = await readUrl(
      'https://discord.gg/zzzz',
      JSON.stringify({ message: 'Unknown Invite' }),
    );
    expect(result).toMatchObject({ blocked: true, reason: PlatformContentBlockedReason.NOT_FOUND });
  });

  it('reads the Dailymotion Data API record', async () => {
    const body = JSON.stringify({
      title: 'A clip',
      description: 'About it',
      'owner.screenname': 'Channel',
      created_time: 1_700_000_000,
      thumbnail_720_url: 'https://s1.dmcdn.net/v/a.jpg',
      duration: 125,
      views_total: 42,
    });
    const { result, seen } = await readUrl('https://dai.ly/x2m8jpp', body);
    expect(seen[0]).toContain('https://api.dailymotion.com/video/x2m8jpp?fields=title,description');
    expect(result).toMatchObject({
      title: 'A clip',
      author: 'Channel',
      caption: 'About it\nDuration 2:05, 42 views.',
      publishedAt: '2023-11-14T22:13:20.000Z',
    });
  });

  it('reads Rutube and answers not found for an error body', async () => {
    const id = '0123456789abcdef0123456789abcdef';
    const body = JSON.stringify({
      title: 'Ролик',
      description: 'Описание',
      author: { name: 'Автор' },
      created_ts: '2024-01-02T03:04:05',
    });
    const ok = await readUrl(`https://rutube.ru/video/${id}/`, body);
    expect(ok.seen).toEqual([
      `https://rutube.ru/api/video/${id}/`,
      `https://rutube.ru/api/play/options/${id}/?format=json`,
    ]);
    expect(ok.result).toMatchObject({
      title: 'Ролик',
      author: 'Автор',
      publishedAt: '2024-01-02T03:04:05.000Z',
    });
    const missing = await readUrl(
      `https://rutube.ru/video/${id}/`,
      JSON.stringify({ detail: 'Страница не найдена.' }),
    );
    expect(missing.result).toMatchObject({
      blocked: true,
      reason: PlatformContentBlockedReason.NOT_FOUND,
    });
  });

  it('reads Odysee oEmbed and treats the plain-text refusal as not found', async () => {
    const url = 'https://odysee.com/@Odysee:8/odysee-welcome:6';
    const ok = await readUrl(url, JSON.stringify({ title: 'Welcome', author_name: 'Odysee' }));
    expect(ok.seen[0]).toContain('https://odysee.com/$/oembed?url=');
    expect(ok.result).toMatchObject({ title: 'Welcome', author: 'Odysee' });
    const bad = await readUrl(url, 'The URL is invalid or is not associated with any claim.');
    expect(bad.result).toMatchObject({
      blocked: true,
      reason: PlatformContentBlockedReason.NOT_FOUND,
    });
  });

  it('answers VK honestly without any fetch', async () => {
    const found = findAdapter(MISC_PUBLIC_ADAPTERS, new URL('https://vk.com/video-12345_678'));
    const fetchPublic = vi.fn();
    const result = await found?.adapter.read(found.match, {
      signal: new AbortController().signal,
      fetchPublic,
    });
    expect(result).toMatchObject({
      blocked: true,
      reason: PlatformContentBlockedReason.UNSUPPORTED,
    });
    expect(fetchPublic).not.toHaveBeenCalled();
  });

  it('reads an archive.org item from its metadata', async () => {
    const body = JSON.stringify({
      metadata: {
        title: 'NASA',
        description: 'Collaborative <a href="x">collection</a>',
        creator: ['NASA', 'IA'],
        mediatype: 'collection',
        publicdate: '2008-09-10 18:05:14',
      },
    });
    const { result, seen } = await readUrl('https://archive.org/details/nasa', body);
    expect(seen).toEqual(['https://archive.org/metadata/nasa']);
    expect(result).toMatchObject({
      title: 'NASA',
      caption: 'Collaborative collection',
      author: 'NASA, IA',
      kind: PlatformContentKind.ARTICLE,
    });
    const missing = await readUrl('https://archive.org/details/nothing', '{}');
    expect(missing.result).toMatchObject({
      blocked: true,
      reason: PlatformContentBlockedReason.NOT_FOUND,
    });
  });

  it('maps the archive.org media type to a kind', async () => {
    const { result } = await readUrl(
      'https://archive.org/details/song',
      JSON.stringify({ metadata: { title: 'Song', mediatype: 'audio' } }),
    );
    expect(result).toMatchObject({ kind: PlatformContentKind.AUDIO });
  });
});

describe('Wayback pages', () => {
  const toolbar =
    '<!-- BEGIN WAYBACK TOOLBAR INSERT --><div id="wm-ipp">Wayback Machine Donate captures</div><!-- END WAYBACK TOOLBAR INSERT -->';
  const page = `<html><head><title>Old page</title>${toolbar}<meta name="author" content="Ann"/></head><body><!-- FILE ARCHIVED ON x > y --><h1>Heading</h1><p>${'Archived words here. '.repeat(5)}</p></body></html>`;

  it('strips the toolbar and comments', () => {
    const clean = stripWaybackToolbar(page);
    expect(clean).not.toContain('wm-ipp');
    expect(clean).not.toContain('FILE ARCHIVED');
    expect(clean).toContain('Heading');
  });

  it('keeps the page when a toolbar marker is never closed', () => {
    expect(stripWaybackToolbar('<!-- BEGIN WAYBACK TOOLBAR INSERT --><p>keep</p>')).toContain(
      'keep',
    );
  });

  it('reads the raw copy as archived text with the capture date', async () => {
    const { result, seen } = await readUrl(
      'https://web.archive.org/web/20200102030405/https://example.com/a?b=1',
      page,
    );
    expect(seen).toEqual([
      'https://web.archive.org/web/20200102030405id_/https://example.com/a?b=1',
    ]);
    expect(result).toMatchObject({
      title: 'Old page',
      author: 'Ann',
      provenance: PlatformContentProvenance.ARCHIVED,
      warnings: ['archived copy captured 2020-01-02T03:04:05.000Z'],
    });
    expect(result).toHaveProperty('caption', expect.stringContaining('Archived words here.'));
    expect(JSON.stringify(result)).not.toContain('Donate');
  });

  it('accepts the single-slash scheme Wayback sometimes shows and rejects non-http inner URLs', () => {
    const ok = findAdapter(
      MISC_PUBLIC_ADAPTERS,
      new URL('https://web.archive.org/web/2020/https:/example.com/x'),
    );
    expect(ok?.match.params['inner']).toBe('https://example.com/x');
    expect(
      findAdapter(
        MISC_PUBLIC_ADAPTERS,
        new URL('https://web.archive.org/web/2020/javascript:alert(1)'),
      ),
    ).toBeNull();
  });

  it('is js-only when the archived copy has no text', async () => {
    const { result } = await readUrl(
      'https://web.archive.org/web/2020/https://example.com/',
      '<html><body><script>x()</script></body></html>',
    );
    expect(result).toMatchObject({ blocked: true, reason: PlatformContentBlockedReason.JS_ONLY });
  });
});

describe('hosts and blocked passthrough', () => {
  it('no read fetches a host outside the adapter hosts', async () => {
    for (const [raw] of MATCHING) {
      const found = findAdapter(MISC_PUBLIC_ADAPTERS, new URL(raw));
      const seen: string[] = [];
      if (found !== null) {
        await found.adapter.read(found.match, ctxFor(found.adapter, '{}', seen));
      }
      for (const fetchedUrl of seen) {
        expect(found?.adapter.hosts).toContain(new URL(fetchedUrl).hostname);
      }
    }
  });

  it('passes a platform refusal through unchanged', async () => {
    const found = findAdapter(
      MISC_PUBLIC_ADAPTERS,
      new URL('https://unsplash.com/photos/Siuwr3uCir0'),
    );
    const refusal = {
      blocked: true as const,
      reason: PlatformContentBlockedReason.FORBIDDEN,
      message: 'no',
    };
    const result = await found?.adapter.read(found.match, {
      signal: new AbortController().signal,
      fetchPublic: vi.fn(async () => refusal),
    });
    expect(result).toEqual(refusal);
  });
});
