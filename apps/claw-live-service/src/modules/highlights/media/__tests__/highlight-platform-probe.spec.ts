// The platform matrix of 2026-12-05: recorded extractors named "live", audio with no codec, containers
// the download cannot keep, and sites that give no length. Only the network is faked: a local
// CONNECT proxy stands where the egress guard stands, and TLS is replaced by the plain socket.

import { createServer, type Server } from 'node:http';
import { type AddressInfo, connect, type Socket } from 'node:net';

import { HighlightErrorCode } from '@claw/shared-types';

import type * as ProcessModule from '../../../../common/utilities/process.utility';

const { run, tlsConnect } = vi.hoisted(() => ({ run: vi.fn(), tlsConnect: vi.fn() }));
vi.mock('../../../../common/utilities/process.utility', async (original) => ({
  ...(await original<typeof ProcessModule>()),
  runBoundedProcess: run,
}));
vi.mock('node:tls', () => ({ connect: tlsConnect }));

import { HighlightProbeRunnerManager } from '../managers/highlight-probe-runner.manager';
import { highlightDownloadArgs, highlightProbeArgs } from '../utilities/highlight-download.utility';
import {
  highlightHintSeconds,
  highlightPlaylistSeconds,
  isHighlightMeasuredDurationUrl,
} from '../utilities/highlight-duration.utility';
import { highlightSourceFileError } from '../utilities/highlight-media-check.utility';
import { parseHighlightProbeOutput } from '../utilities/highlight-probe-parse.utility';

const line = (info: Record<string, unknown>): string =>
  `${JSON.stringify({ id: 'x', title: 'T', vcodec: 'avc1', ...info })}\n`;
const parse = (info: Record<string, unknown>, measured?: number) =>
  parseHighlightProbeOutput(line(info), 3600, measured);

describe('recorded extractors with "live" in their name', () => {
  it.each(['IchinanaLiveClip', 'IchinanaLiveVOD'])('accepts a %s with a length', (key) => {
    expect(parse({ duration: 58, extractor_key: key }).facts?.durationMs).toBe(58_000);
  });

  it.each(['IchinanaLive', 'HuyaLive', 'LRTStream'])('still refuses %s with no state', (key) => {
    const result = parse({ duration: key === 'LRTStream' ? null : 58, extractor_key: key });
    expect(result.errorCode).toBe(HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED);
  });

  it('never measures a length for a live-named source', () => {
    expect(parse({ extractor_key: 'HuyaLive' }, 60).facts).toBeNull();
    expect(parse({ extractor_key: 'HuyaLive' }).needsDuration).toBeFalsy();
  });

  it('still refuses a live room of the recorded extractor', () => {
    expect(parse({ duration: 5, extractor_key: 'IchinanaLiveClip', is_live: true }).errorCode).toBe(
      HighlightErrorCode.HIGHLIGHT_SOURCE_IS_LIVE,
    );
  });
});

describe('audio with no video codec named', () => {
  it.each(['mp3', 'm4a', 'ogg', 'opus', 'wav', 'flac', 'aac'])(
    'refuses a %s at the probe, before any download',
    (ext) => {
      expect(parse({ duration: 60, vcodec: null, ext, acodec: ext }).errorCode).toBe(
        HighlightErrorCode.HIGHLIGHT_SOURCE_NO_VIDEO,
      );
    },
  );

  it('keeps a video whose codecs the site does not name', () => {
    expect(parse({ duration: 60, vcodec: null, ext: 'mp4' }).facts).not.toBeNull();
    expect(parse({ duration: 60, vcodec: null, ext: 'webm', width: 640 }).facts).not.toBeNull();
  });
});

describe('a stated frame width of 0', () => {
  // What yt-dlp printed for UN Web TV: an AAC-only MP4 listed as 1080p.
  const unWebTv = { duration: 7974, ext: 'mp4', vcodec: '', width: 0, height: 1080, tbr: 4000 };

  it('with no video codec is sound only, refused at the link check', () => {
    expect(parse({ ...unWebTv, duration: 600 }).errorCode).toBe(
      HighlightErrorCode.HIGHLIGHT_SOURCE_NO_VIDEO,
    );
  });

  it.each([
    ['no width at all', { width: undefined }],
    ['a null width', { width: null, height: null }],
    ['a named video codec', { vcodec: 'h264' }],
    ['a real width', { width: 1920 }],
  ])('is not assumed from incomplete metadata: %s', (_name, change) => {
    expect(parse({ ...unWebTv, duration: 600, ...change }).facts).not.toBeNull();
  });
});

describe('which format is taken', () => {
  const formats = (durationMs?: number) => {
    const list = highlightDownloadArgs({
      proxyUrl: 'http://127.0.0.1:5',
      watchUrl: 'https://www.twitch.tv/videos/1',
      directory: '/v/x',
      maxBytes: 2_147_483_645n,
      maxHeight: 720,
      durationMs,
      variant: [],
    });
    return list[list.indexOf('--format') + 1] ?? '';
  };

  it('first one whose bit rate keeps the whole video under the scan limit', () => {
    // 2 hours into 90% of the limit is 2151 kbit/s: Twitch's 4667 source is out, its 2146 one is in.
    const [first] = formats(7_188_000).split('+ba');
    expect(first).toContain('[width>?0][filesize<=?1932735280][tbr<=?2151]');
  });

  it('then any with a picture, then anything, so the byte cap stays the real limit', () => {
    const choices = formats(7_188_000).split('/');
    expect(choices).toHaveLength(6);
    expect(choices[2]).toContain('[width>?0]');
    expect(choices[2]).not.toContain('tbr');
    expect(choices[4]).not.toContain('width');
  });

  it('asks for a picture only when the length is unknown', () => {
    expect(formats()).not.toContain('tbr');
    expect(formats().split('/')).toHaveLength(4);
  });
});

describe('containers the download cannot keep', () => {
  const args = [
    highlightProbeArgs({
      proxyUrl: 'http://127.0.0.1:5',
      watchUrl: 'https://archive.org/details/x',
      maxHeight: 1080,
      variant: [],
    }),
    highlightDownloadArgs({
      proxyUrl: 'http://127.0.0.1:5',
      watchUrl: 'https://archive.org/details/x',
      directory: '/v/x',
      maxBytes: 10n,
      maxHeight: 1080,
      variant: [],
    }),
  ];

  it.each(['ogv', 'mpg', 'mpeg', 'avi', 'wmv', '3gp', 'unknown_video'])(
    'probe and download both leave %s out of the single-file choice',
    (ext) => {
      for (const list of args) {
        const format = list[list.indexOf('--format') + 1] ?? '';
        for (const single of format.split('/b[').slice(1)) {
          expect(single).toContain(`[ext!=?${ext}]`);
        }
      }
    },
  );
});

describe('which sites are measured', () => {
  it.each([
    'https://bsky.app/profile/a/post/b',
    'https://picarto.tv/a/profile/videos/1',
    'https://www.lrt.lt/mediateka/irasas/1/x',
    'https://dropbox.com/s/a/b.mp4',
    'https://www.instagram.com/reel/abcde/',
  ])('%s', (url) => {
    expect(isHighlightMeasuredDurationUrl(url)).toBe(true);
  });

  it.each([
    'https://www.linkedin.com/posts/x',
    'https://www.youtube.com/watch?v=1',
    'https://lrt.lt.evil.example/x',
    'not a url',
  ])('not %s', (url) => {
    expect(isHighlightMeasuredDurationUrl(url)).toBe(false);
  });

  it('asks yt-dlp for the format links only there', () => {
    const print = (watchUrl: string) => {
      const list = highlightProbeArgs({
        proxyUrl: 'http://127.0.0.1:5',
        watchUrl,
        maxHeight: 1080,
        variant: [],
      });
      return list[list.indexOf('--print') + 1] ?? '';
    };
    expect(print('https://picarto.tv/a/profile/videos/1')).toContain('formats.:.url');
    expect(print('https://vimeo.com/1')).not.toContain('formats');
  });
});

const VOD = [
  '#EXTM3U',
  '#EXT-X-TARGETDURATION:10',
  '#EXTINF:10.000,',
  'a.ts',
  '#EXTINF:9.5,title',
  'b.ts',
  '#EXT-X-ENDLIST',
].join('\r\n');

describe('playlist length', () => {
  it('adds the segments of a finished playlist', () => {
    expect(highlightPlaylistSeconds(VOD)).toBeCloseTo(19.5);
  });

  it('reads a figure with many decimals, as Dropbox writes it', () => {
    const text = VOD.replace('#EXTINF:10.000,', '#EXTINF:4.0040000000000004,');
    expect(highlightPlaylistSeconds(text)).toBeCloseTo(13.504);
  });

  it.each([
    ['unfinished (live)', VOD.replace('#EXT-X-ENDLIST', '')],
    ['a master playlist', '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nv.m3u8\n#EXT-X-ENDLIST'],
    ['not a playlist', '<html>#EXTINF:10,\n#EXT-X-ENDLIST'],
    ['no segments', '#EXTM3U\n#EXT-X-ENDLIST'],
    ['a broken segment', VOD.replace('#EXTINF:9.5,', '#EXTINF:-9,')],
    ['an absurd segment', VOD.replace('#EXTINF:9.5,', '#EXTINF:999999,')],
  ])('is unknown for %s', (_name, text) => {
    expect(highlightPlaylistSeconds(text)).toBeNull();
  });
});

describe('the length in an Instagram media link', () => {
  const link = (payload: unknown) =>
    `https://x.fbcdn.net/v.mp4?efg=${Buffer.from(JSON.stringify(payload)).toString('base64url')}`;

  it('takes the longest the links state', () => {
    expect(highlightHintSeconds([link({ duration_s: 4 }), link({ duration_s: 31 })])).toBe(31);
  });

  it.each([
    [[]],
    [['https://x.fbcdn.net/v.mp4']],
    [['https://x.fbcdn.net/v.mp4?efg=%%%']],
    [[link({ duration_s: '31' })]],
    [[link({ duration_s: -1 })]],
    [[link(null)]],
  ])('is unknown for %j', (links) => {
    expect(highlightHintSeconds(links)).toBeNull();
  });
});

const servers: Server[] = [];
afterAll(() => {
  for (const server of servers) server.close();
});

async function listen(server: Server): Promise<number> {
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return (server.address() as AddressInfo).port;
}

/** A CONNECT proxy in front of one fake origin; `asked` is every authority it was asked for. */
async function fakeNetwork(
  origin: (path: string) => { status: number; body?: string; location?: string },
): Promise<{ url: string; asked: string[] }> {
  const asked: string[] = [];
  const originPort = await listen(
    createServer((request, response) => {
      const answer = origin(request.url ?? '');
      response.writeHead(answer.status, answer.location ? { location: answer.location } : {});
      response.end(answer.body ?? '');
    }),
  );
  const proxy = createServer();
  proxy.on('connect', (request, client: Socket) => {
    asked.push(request.url ?? '');
    if ((request.url ?? '').startsWith('inside.')) {
      client.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      return;
    }
    const upstream = connect({ host: '127.0.0.1', port: originPort }, () => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      client.pipe(upstream).pipe(client);
    });
    client.on('error', () => upstream.destroy());
    upstream.on('error', () => client.destroy());
  });
  const port = await listen(proxy);
  return { url: `http://127.0.0.1:${String(port)}`, asked };
}

const runnerFor = (url: string) =>
  new HighlightProbeRunnerManager({
    openRun: () =>
      Promise.resolve({
        url,
        stats: () => ({ refused: { INTERNAL: 0 } }),
        close: () => Promise.resolve(),
      }),
  } as never);

const answers = (info: Record<string, unknown>): void => {
  run.mockResolvedValue({ exitCode: 0, stdout: Buffer.from(line(info)), stderrTail: '' });
};

describe('a site that gives no length', () => {
  const WATCH = 'https://picarto.tv/a/profile/videos/1';
  const info = {
    extractor_key: 'PicartoVod',
    'formats.:.url': ['https://cdn.example/v/i.m3u8?s=1'],
  };

  beforeEach(() => {
    run.mockReset();
    // TLS is the plain socket here; the server name is still the one asked for.
    tlsConnect.mockReset();
    tlsConnect.mockImplementation((options: { socket: Socket }) => options.socket);
  });

  it('is measured from the finished playlist, through the guard, and priced on it', async () => {
    const network = await fakeNetwork(() => ({ status: 200, body: VOD }));
    answers(info);
    const facts = await runnerFor(network.url).read(WATCH, 3600);
    expect(facts.durationMs).toBe(19_500);
    expect(network.asked).toEqual(['cdn.example:443']);
    expect(tlsConnect.mock.calls[0]?.[0]).toMatchObject({ servername: 'cdn.example' });
  });

  it("is held to the caller's length limit", async () => {
    const network = await fakeNetwork(() => ({ status: 200, body: VOD }));
    answers(info);
    await expect(runnerFor(network.url).read(WATCH, 10)).rejects.toMatchObject({
      code: HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LONG,
    });
  });

  it('follows one redirect, each hop through the guard', async () => {
    const network = await fakeNetwork((path) =>
      path === '/next'
        ? { status: 200, body: VOD }
        : { status: 302, location: 'https://other.example/next' },
    );
    answers(info);
    await expect(runnerFor(network.url).read(WATCH, 3600)).resolves.toMatchObject({
      durationMs: 19_500,
    });
    expect(network.asked).toEqual(['cdn.example:443', 'other.example:443']);
  });

  it.each([
    ['an unfinished playlist', () => ({ status: 200, body: VOD.replace('#EXT-X-ENDLIST', '') })],
    ['a 403', () => ({ status: 403 })],
    ['a redirect to an unreadable address', () => ({ status: 302, location: 'https://[' })],
    ['a redirect to plain http', () => ({ status: 302, location: 'http://cdn.example/x.m3u8' })],
    ['an endless redirect', () => ({ status: 302, location: 'https://cdn.example/v/i.m3u8?s=1' })],
    ['an oversized body', () => ({ status: 200, body: `${VOD}\n#`.padEnd(9_000_000, 'x') })],
  ])('stays refused after %s', async (_name, origin) => {
    const network = await fakeNetwork(origin);
    answers(info);
    await expect(runnerFor(network.url).read(WATCH, 3600)).rejects.toMatchObject({
      code: HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED,
    });
    expect(network.asked.length).toBeLessThanOrEqual(3);
  });

  it.each([
    'http://cdn.example/v.m3u8',
    'https://cdn.example:8443/v.m3u8',
    'https://user:pw@cdn.example/v.m3u8',
    'file:///etc/passwd',
    'https://127.0.0.1/v.m3u8',
    'https://[::1]/v.m3u8',
    'https://cdn.example/v.mp4',
  ])('never fetches %s', async (media) => {
    const network = await fakeNetwork(() => ({ status: 200, body: VOD }));
    answers({ ...info, 'formats.:.url': [media] });
    await expect(runnerFor(network.url).read(WATCH, 3600)).rejects.toMatchObject({
      code: HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED,
    });
    expect(network.asked).toEqual([]);
  });

  it('stays refused when the guard refuses the destination', async () => {
    const network = await fakeNetwork(() => ({ status: 200, body: VOD }));
    answers({ ...info, 'formats.:.url': ['https://inside.example/v.m3u8'] });
    await expect(runnerFor(network.url).read(WATCH, 3600)).rejects.toMatchObject({
      code: HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED,
    });
    expect(tlsConnect).not.toHaveBeenCalled();
  });

  it('is never measured for a site that is not on the list', async () => {
    const network = await fakeNetwork(() => ({ status: 200, body: VOD }));
    answers(info);
    await expect(runnerFor(network.url).read('https://vimeo.com/1', 3600)).rejects.toMatchObject({
      code: HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED,
    });
    expect(network.asked).toEqual([]);
  });

  it('reads Instagram from its media links, with no extra request', async () => {
    const network = await fakeNetwork(() => ({ status: 200, body: VOD }));
    const efg = Buffer.from(JSON.stringify({ duration_s: 42 })).toString('base64url');
    answers({
      extractor_key: 'Instagram',
      'formats.:.url': [`https://x.fbcdn.net/a.mp4?efg=${efg}`],
    });
    await expect(
      runnerFor(network.url).read('https://www.instagram.com/reel/abcde/', 3600),
    ).resolves.toMatchObject({ durationMs: 42_000 });
    expect(network.asked).toEqual([]);
  });
});

describe('a measured length is checked against the file, before anything is charged', () => {
  const info = {
    hasVideo: true,
    hasAudio: true,
    width: 1280,
    height: 720,
    framesPerSecond: 30,
    durationMs: 120_000,
    formatName: 'mov',
    videoCodec: 'h264',
    audioCodec: 'aac',
    bytes: 1n,
  };
  const limits = { expectedMs: 60_000, maxSeconds: 7200, maxHeight: 1080 };

  it('refuses a file longer than what was measured and priced', () => {
    expect(highlightSourceFileError(info, { ...limits, measuredDuration: true })).toBe(
      HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED,
    );
    expect(
      highlightSourceFileError(
        { ...info, durationMs: 63_000 },
        { ...limits, measuredDuration: true },
      ),
    ).toBeNull();
  });

  it('changes nothing for a length the site reported', () => {
    expect(highlightSourceFileError(info, limits)).toBeNull();
  });
});
