import { describe, expect, it } from 'vitest';

import { isHostAllowed } from '../../../platforms/utilities/platform-host-rule.utility';
import { isPlatformApiHost } from '../../../platforms/utilities/platform-http.utility';
import { PlatformContentBlockedReason } from '../../enums/platform-content-blocked-reason.enum';
import type {
  PlatformContentBlocked,
  PlatformContentContext,
  PlatformContentReadResult,
  PlatformContentRecord,
} from '../../types/platform-content.types';
import { findAdapter } from '../../utilities/find-adapter.utility';
import { scanNameFor } from '../../utilities/scan-name.utility';
import { pickCaptionTrack, transcriptLinesOf } from '../../utilities/transcript.utility';
import { PLATFORM_CONTENT_ADAPTER_LIST } from '..';

type Routes = Record<string, string | PlatformContentBlocked>;

type Run = { result: PlatformContentReadResult; seen: string[] };

/** Routes are matched by "the URL contains this". A host outside the adapter's list is refused like the real one. */
async function read(
  raw: string,
  routes: Routes,
  signal: AbortSignal = new AbortController().signal,
): Promise<Run> {
  const found = findAdapter(PLATFORM_CONTENT_ADAPTER_LIST, new URL(raw));
  if (found === null) {
    throw new Error(`no adapter for ${raw}`);
  }
  const seen: string[] = [];
  const ctx: PlatformContentContext = {
    signal,
    fetchPublic: async (url) => {
      if (!isHostAllowed(new URL(url).hostname, found.adapter.hosts)) {
        return {
          blocked: true,
          reason: PlatformContentBlockedReason.UNSUPPORTED,
          message: 'host not allowed',
        };
      }
      seen.push(url);
      const key = Object.keys(routes).find((part) => url.includes(part));
      const answer = key === undefined ? undefined : routes[key];
      if (answer === undefined) {
        return { blocked: true, reason: PlatformContentBlockedReason.NOT_FOUND, message: 'none' };
      }
      return typeof answer === 'string' ? { text: answer, url } : answer;
    },
  };
  return { result: await found.adapter.read(found.match, ctx), seen };
}

function record(run: Run): PlatformContentRecord {
  if ('blocked' in run.result) {
    throw new Error(`blocked: ${run.result.message}`);
  }
  return run.result;
}

const json = (value: unknown): string => JSON.stringify(value);

const VTT = `WEBVTT

1
00:00:05.237 --> 00:00:08.043
<i>Here at Vimeo,</i>

2
00:00:08.043 --> 00:00:11.022
<v SPEAKER_01>videos &amp; players.
`;

const SRT = `1
00:00:00,000 --> 00:00:04,960
Lorem ipsum dolor sit amet.

2
00:01:05,520 --> 00:01:09,860
Consectetur adipiscing elit.
`;

const LINES_VTT = [{ t: 5, text: 'Here at Vimeo, videos & players.' }];
const LINES_SRT = [
  { t: 0, text: 'Lorem ipsum dolor sit amet.' },
  { t: 65, text: 'Consectetur adipiscing elit.' },
];
const UNREAD = 'the transcript could not be read';
const AUTOMATIC = 'the transcript is automatic captions and may contain mistakes';

const refusal = (reason: PlatformContentBlockedReason): PlatformContentBlocked => ({
  blocked: true,
  reason,
  message: 'no',
});

const VIMEO = 'https://vimeo.com/76979871';
const vimeoRoutes = (config: unknown, captions: string | PlatformContentBlocked = VTT): Routes => ({
  '/api/oembed.json': json({ title: 'Intro', author_name: 'Vimeo' }),
  '/video/76979871/config': json(config),
  'captions.vimeo.com/captions/': captions,
});
const vimeoConfig = (tracks: unknown[]): unknown => ({ request: { text_tracks: tracks } });
const EN_TRACK = { lang: 'en', url: 'https://captions.vimeo.com/captions/2.vtt?sig=b' };

describe('Vimeo transcript', () => {
  it('reads the English track the embed player lists', async () => {
    const run = await read(
      VIMEO,
      vimeoRoutes(
        vimeoConfig([
          { lang: 'de', url: 'https://captions.vimeo.com/captions/1.vtt?sig=a' },
          EN_TRACK,
        ]),
      ),
    );
    expect(record(run)).toMatchObject({
      title: 'Intro',
      transcript: LINES_VTT,
      warnings: ['transcript language: en'],
    });
    expect(run.seen.slice(1)).toEqual([
      'https://player.vimeo.com/video/76979871/config',
      'https://captions.vimeo.com/captions/2.vtt?sig=b',
    ]);
  });

  it('a video with no captions is the same record as before', async () => {
    const result = record(await read(VIMEO, vimeoRoutes(vimeoConfig([]))));
    expect(result).not.toHaveProperty('transcript');
    expect(result.warnings).toEqual([]);
  });

  it.each([PlatformContentBlockedReason.FORBIDDEN, PlatformContentBlockedReason.RATE_LIMITED])(
    'keeps the record and says so when the caption file answers %s',
    async (reason) => {
      const result = record(
        await read(VIMEO, vimeoRoutes(vimeoConfig([EN_TRACK]), refusal(reason))),
      );
      expect(result).toMatchObject({ title: 'Intro', warnings: [UNREAD] });
      expect(result).not.toHaveProperty('transcript');
    },
  );

  it('never fetches a caption address on another host', async () => {
    const run = await read(
      VIMEO,
      vimeoRoutes(vimeoConfig([{ lang: 'en', url: 'https://evil.example/c.vtt' }])),
    );
    expect(record(run).warnings).toEqual([UNREAD]);
    expect(run.seen.some((url) => url.includes('evil.example'))).toBe(false);
  });

  it('a scan refusal of the caption file ends the whole read', async () => {
    const run = await read(
      VIMEO,
      vimeoRoutes(vimeoConfig([EN_TRACK]), refusal(PlatformContentBlockedReason.SCAN_REFUSED)),
    );
    expect(run.result).toMatchObject({
      blocked: true,
      reason: PlatformContentBlockedReason.SCAN_REFUSED,
    });
  });

  it('a scan cut off by the read deadline drops only the captions', async () => {
    const result = record(
      await read(
        VIMEO,
        vimeoRoutes(vimeoConfig([EN_TRACK]), refusal(PlatformContentBlockedReason.SCAN_REFUSED)),
        AbortSignal.abort(),
      ),
    );
    expect(result).toMatchObject({ title: 'Intro', warnings: [UNREAD] });
    expect(result).not.toHaveProperty('transcript');
  });
});

describe('Dailymotion transcript', () => {
  const url = 'https://www.dailymotion.com/video/x7tgad0';
  const routes = (list: unknown[]): Routes => ({
    '/services/oembed': json({ title: 'Clip' }),
    '/video/x7tgad0/subtitles': json({ list }),
    'dmcdn.net/': SRT,
  });

  it('reads the subtitles of the public Data API, a written track before an automatic one', async () => {
    const run = await read(
      url,
      routes([
        { language: 'en-auto', url: 'https://static2.dmcdn.net/auto.srt' },
        { language: 'fr', url: 'https://static2.dmcdn.net/fr.srt' },
      ]),
    );
    expect(record(run)).toMatchObject({
      transcript: LINES_SRT,
      warnings: ['transcript language: fr'],
    });
    expect(run.seen.at(-1)).toBe('https://static2.dmcdn.net/fr.srt');
  });

  it('says when only automatic captions exist', async () => {
    const run = await read(
      url,
      routes([{ language: 'en-auto', url: 'https://static1.dmcdn.net/a.srt' }]),
    );
    expect(record(run).warnings).toEqual(['transcript language: en', AUTOMATIC]);
  });

  it.each([
    'https://static2.dmcdn.net.evil.example/a.srt',
    'https://evil.dmcdn.net/a.srt',
    'http://static2.dmcdn.net:8080@169.254.169.254/a.srt',
    'not a url',
  ])('does not read %s', async (address) => {
    const run = await read(url, routes([{ language: 'en', url: address }]));
    expect(record(run).warnings).toEqual([UNREAD]);
    expect(run.seen).toHaveLength(2);
  });
});

describe('Rutube transcript', () => {
  const id = '115a615224f2494e0a8e24b532316e2a';

  it('reads the caption the player options list', async () => {
    const run = await read(`https://rutube.ru/video/${id}/`, {
      [`/api/video/${id}/`]: json({ title: 'Ролик' }),
      [`/api/play/options/${id}/`]: json({
        captions: [
          { file: 'https://pic.rtbcdn.ru/subtitle/a.srt', code: 'ru', is_autogenerated: true },
        ],
      }),
      'pic.rtbcdn.ru/': SRT,
    });
    expect(record(run)).toMatchObject({
      transcript: LINES_SRT,
      warnings: ['transcript language: ru', AUTOMATIC],
    });
  });
});

describe('Bluesky transcript', () => {
  const url = 'https://bsky.app/profile/bsky.app/post/3n3ufqhdgyc25';
  const base = 'https://video.bsky.app/watch/did%3Aplc%3Aabc/bafy';
  const thread = (embed: unknown): string =>
    json({
      thread: {
        post: {
          author: { handle: 'bsky.app' },
          record: { text: 'A video', createdAt: '2026-12-01T00:00:00Z' },
          embed,
        },
        replies: [],
      },
    });
  const video = {
    $type: 'app.bsky.embed.video#view',
    playlist: `${base}/playlist.m3u8`,
  };
  const master = [
    '#EXTM3U',
    '#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="subs",LANGUAGE="en",URI="subtitles/en.m3u8"',
    '#EXT-X-STREAM-INF:BANDWIDTH=1,SUBTITLES="subs"',
    '360p/video.m3u8',
  ].join('\n');

  it('follows the master playlist to the subtitle file and never asks for video', async () => {
    const run = await read(url, {
      getPostThread: thread(video),
      '/playlist.m3u8': master,
      'subtitles/en.m3u8': '#EXTM3U\n#EXTINF:157.9,\nen.vtt\n#EXT-X-ENDLIST\n',
      'subtitles/en.vtt': VTT,
    });
    expect(record(run)).toMatchObject({
      transcript: LINES_VTT,
      warnings: ['transcript language: en'],
    });
    expect(run.seen.slice(1)).toEqual([
      `${base}/playlist.m3u8`,
      `${base}/subtitles/en.m3u8`,
      `${base}/subtitles/en.vtt`,
    ]);
  });

  it('finds the video inside a quote post', async () => {
    const run = await read(url, {
      getPostThread: thread({ media: video }),
      '/playlist.m3u8': '#EXTM3U\n360p/video.m3u8\n',
    });
    expect(record(run).warnings).toEqual([]);
    expect(run.seen).toHaveLength(2);
  });

  it('a post with no video asks for nothing more', async () => {
    const run = await read(url, { getPostThread: thread(undefined) });
    expect(run.seen).toHaveLength(1);
  });

  it('a playlist that points at another host is not followed', async () => {
    const run = await read(url, {
      getPostThread: thread(video),
      '/playlist.m3u8': '#EXT-X-MEDIA:TYPE=SUBTITLES,URI="https://evil.example/s.m3u8"',
    });
    expect(record(run).warnings).toEqual([UNREAD]);
    expect(run.seen.some((seen) => seen.includes('evil.example'))).toBe(false);
  });
});

describe('Wikimedia Commons transcript', () => {
  const url = 'https://commons.wikimedia.org/wiki/File:Elephants_Dream_(2006).webm';
  const info = (mime: string): string =>
    json({ query: { pages: [{ title: 'File:E.webm', imageinfo: [{ mime }] }] } });
  const timedtext = json({
    query: {
      pages: [
        {
          videoinfo: [
            {
              timedtext: [
                {
                  src: 'https://commons.wikimedia.org/w/api.php?action=timedtext&lang=ar',
                  type: 'text/vtt',
                  srclang: 'ar',
                },
                {
                  src: 'https://commons.wikimedia.org/w/api.php?action=timedtext&lang=en',
                  type: 'text/vtt',
                  srclang: 'en',
                },
              ],
            },
          ],
        },
      ],
    },
  });

  it('reads the English TimedText track of a video', async () => {
    const run = await read(url, {
      'prop=imageinfo': info('video/webm'),
      'prop=videoinfo': timedtext,
      'action=timedtext&lang=en': VTT,
    });
    expect(record(run)).toMatchObject({
      transcript: LINES_VTT,
      warnings: ['transcript language: en'],
    });
  });

  it('asks for no captions of a picture', async () => {
    const run = await read(url, { 'prop=imageinfo': info('image/jpeg') });
    expect(run.seen).toHaveLength(1);
  });
});

describe('Internet Archive transcript', () => {
  const url = 'https://archive.org/details/talk-1';
  const item = (extra: Record<string, unknown>, files: unknown[]): string =>
    json({ metadata: { title: 'Talk', mediatype: 'movies', ...extra }, files });

  it('reads a public caption file, its name encoded into the download address', async () => {
    const run = await read(url, {
      '/metadata/talk-1': item({}, [{ name: 'talk.mp4' }, { name: 'day 1/Talk #1.en.srt' }]),
      '/download/talk-1/': SRT,
    });
    expect(record(run)).toMatchObject({
      transcript: LINES_SRT,
      warnings: ['the recording itself was not read', 'transcript language: en'],
    });
    expect(run.seen[1]).toBe('https://archive.org/download/talk-1/day%201/Talk%20%231.en.srt');
  });

  it('says when it read one caption file of several', async () => {
    const run = await read(url, {
      '/metadata/talk-1': item({}, [{ name: 'a.asr.srt' }, { name: 'b.srt' }]),
      '/download/talk-1/': SRT,
    });
    expect(record(run).warnings).toContain(
      'this item has several caption files; only one was read',
    );
    expect(run.seen[1]).toBe('https://archive.org/download/talk-1/b.srt');
  });

  it.each([
    ['an access-restricted item', item({ 'access-restricted-item': 'true' }, [{ name: 'a.srt' }])],
    ['a private file', item({}, [{ name: 'a.srt', private: 'true' }])],
    ['a name that climbs out of the item', item({}, [{ name: '../other/a.srt' }])],
    ['an item with no caption file', item({}, [{ name: 'a.mp4' }, 7, null])],
  ])('never asks for captions of %s', async (_label, metadata) => {
    const run = await read(url, { '/metadata/talk-1': metadata, '/download/': SRT });
    expect(run.seen).toHaveLength(1);
    expect(record(run).warnings).toEqual([
      'item metadata only; the files themselves were not read',
    ]);
  });
});

describe('Substack transcript', () => {
  const url = 'https://dwarkesh.substack.com/p/rsiobjections';
  const post = (audience: string, field = 'podcastUpload'): string =>
    json({
      id: 1,
      title: 'Episode',
      audience,
      body_html: '<p>Notes</p>',
      [field]: {
        transcription: {
          signed_captions: [
            { language: 'en', original: true, url: 'https://substackcdn.com/v/en.vtt?Sig=a' },
          ],
        },
      },
    });

  it.each(['podcastUpload', 'videoUpload'])('reads the captions of a public %s', async (field) => {
    const run = await read(url, {
      '/api/v1/posts/': post('everyone', field),
      '/comments': '{"comments":[]}',
      'substackcdn.com/': VTT,
    });
    expect(record(run)).toMatchObject({ caption: 'Notes', transcript: LINES_VTT });
  });

  it.each(['only_paid', 'founding', 'only_free', ''])(
    'never asks for the captions of a "%s" post',
    async (audience) => {
      const run = await read(url, {
        '/api/v1/posts/': post(audience),
        '/comments': '{"comments":[]}',
        'substackcdn.com/': VTT,
      });
      expect(record(run)).not.toHaveProperty('transcript');
      expect(run.seen.some((seen) => seen.includes('substackcdn'))).toBe(false);
    },
  );
});

describe('which adapters read transcripts', () => {
  const withTranscript = PLATFORM_CONTENT_ADAPTER_LIST.filter(
    (adapter) => adapter.capabilities?.transcript === true,
  );

  it('is exactly the seven platforms with public captions; YouTube is not one', () => {
    expect(withTranscript.map((adapter) => adapter.id).sort()).toEqual([
      'blog-substack',
      'forum-wikimedia-commons',
      'misc-archive-item',
      'misc-rutube',
      'oembed-dailymotion',
      'oembed-vimeo',
      'social-bluesky',
    ]);
  });

  it('every caption host is one the shared fetch path allows', () => {
    for (const adapter of withTranscript) {
      for (const host of adapter.hosts.filter((name) => !name.startsWith('*.'))) {
        expect(isPlatformApiHost(host), host).toBe(true);
      }
    }
  });

  it('captions are scanned as plain text', () => {
    expect(scanNameFor('text/vtt, text/plain;q=0.9, */*;q=0.1')).toEqual({
      filename: 'platform-content.txt',
      mimeType: 'text/plain',
    });
  });
});

describe('caption parsing', () => {
  it('prefers written over automatic, then the spoken language, then English', () => {
    expect(
      pickCaptionTrack([
        { url: 'a', language: 'en', automatic: true },
        { url: 'b', language: 'de' },
        { url: 'c', language: 'en' },
        { url: 'd', language: 'fr', original: true },
      ])?.url,
    ).toBe('d');
    expect(pickCaptionTrack([])).toBeUndefined();
  });

  it('marks a file longer than what is kept', () => {
    const long = Array.from(
      { length: 4_000 },
      (_, n) => `00:00:01.000 --> 00:00:02.000\nsentence number ${String(n)}.\n`,
    ).join('\n');
    const { lines, cut } = transcriptLinesOf(long);
    expect(cut).toBe(true);
    expect(lines.length).toBeLessThanOrEqual(2_000);
  });

  it.each([
    ['unclosed tags', `00:00:01.000 --> 00:00:02.000\n${'<script'.repeat(60_000)}\n`],
    ['open brackets', `00:00:01.000 --> 00:00:02.000\n${'<'.repeat(400_000)}\n`],
    ['ampersands', `00:00:01.000 --> 00:00:02.000\n${'&amp'.repeat(100_000)}\n`],
    ['arrows', '-->\n'.repeat(100_000)],
  ])('reads a hostile 400 KB file of %s in under a second', (_label, body) => {
    const started = Date.now();
    transcriptLinesOf(body);
    expect(Date.now() - started).toBeLessThan(1_000);
  });
});
