import { join, resolve } from 'node:path';

import { HighlightErrorCode } from '@claw/shared-types';

import { HighlightAssetKind } from '../../../../generated/prisma';
import { HIGHLIGHT_SWEEP_SHEET_LAYOUT } from '../constants/highlight-ffmpeg.constants';
import {
  highlightDiskAdmits,
  highlightDiskTotals,
  highlightReservationBytes,
  highlightSourceBytesEstimate,
} from '../utilities/highlight-disk.utility';
import {
  highlightDownloadArgs,
  highlightDownloadProgress,
  highlightProbeArgs,
  highlightWireCap,
  highlightYtdlpVariants,
  judgeHighlightDownload,
} from '../utilities/highlight-download.utility';
import {
  highlightAudioArgs,
  highlightFfprobeArgs,
  highlightFrameArgs,
  highlightScanArgs,
  highlightSheetArgs,
  highlightSheetFilters,
  highlightUploadFfprobeArgs,
} from '../utilities/highlight-ffmpeg-args.utility';
import { parseHighlightFfprobe } from '../utilities/highlight-ffprobe-parse.utility';
import {
  assertHighlightFrameRequest,
  assertHighlightLayout,
  highlightSheetCount,
  highlightSheetFile,
  highlightSourceFileError,
} from '../utilities/highlight-media-check.utility';
import {
  highlightAssetPath,
  highlightRelativePath,
  highlightWorkFilePath,
} from '../utilities/highlight-media-path.utility';
import { parseHighlightProbeOutput } from '../utilities/highlight-probe-parse.utility';
import {
  highlightProbeTokenKey,
  readHighlightProbeTokenClaims,
  signHighlightProbeToken,
} from '../utilities/highlight-probe-token.utility';
import { createHighlightScanParser } from '../utilities/highlight-scan-parser.utility';
import {
  isHighlightWatchUrl,
  parseHighlightSource,
  toHighlightSource,
} from '../utilities/highlight-source-url.utility';
import {
  highlightScanRange,
  highlightScanUnits,
} from '../utilities/highlight-stage-outcome.utility';
import { highlightYtdlpErrorCode } from '../utilities/highlight-ytdlp-error.utility';

const ROOT = resolve('/tmp/highlight-root');
const GIB = 1024n ** 3n;
const YOUTUBE = 'https://www.youtube.com/watch?v=jNQXAC9IVRw';

describe('media paths', () => {
  it('builds only fixed names inside the job folder, with the partial suffix', () => {
    expect(highlightWorkFilePath(ROOT, 'job_1', 'audio.wav')).toBe(
      join(ROOT, 'work', 'job_1', 'audio.wav'),
    );
    expect(highlightWorkFilePath(ROOT, 'job_1', 'sheets-3', 7)).toBe(
      join(ROOT, 'work', 'job_1', 'sheets-3.part-7'),
    );
  });

  it.each(['..', '../x', 'a/b', 'a\\b', '.env', 'x..wav', 'A.wav', 'x.sh', '', 'a'.repeat(80)])(
    'refuses the name %j',
    (name) => {
      expect(() => highlightWorkFilePath(ROOT, 'job_1', name)).toThrow();
    },
  );

  it.each(['..', 'a/b', '', 'a b', 'x'.repeat(200)])('refuses the job id %j', (jobId) => {
    expect(() => highlightWorkFilePath(ROOT, jobId, 'audio.wav')).toThrow();
  });

  it('refuses a negative or fractional generation', () => {
    expect(() => highlightWorkFilePath(ROOT, 'j', 'audio.wav', -1)).toThrow();
    expect(() => highlightWorkFilePath(ROOT, 'j', 'audio.wav', 1.5)).toThrow();
  });

  it('accepts a stored path only in the area of its kind and under its own job', () => {
    expect(highlightAssetPath(ROOT, 'j1', HighlightAssetKind.SOURCE, 'work/j1/source.mkv')).toBe(
      join(ROOT, 'work', 'j1', 'source.mkv'),
    );
    const refused: [HighlightAssetKind, string][] = [
      [HighlightAssetKind.SOURCE, 'clips/j1/source.mkv'],
      [HighlightAssetKind.CLIP_VIDEO, 'work/j1/clip.mp4'],
      [HighlightAssetKind.SOURCE, 'work/j2/source.mkv'],
      [HighlightAssetKind.SOURCE, 'work/j1/../j2/source.mkv'],
      [HighlightAssetKind.SOURCE, 'work/j1'],
      [HighlightAssetKind.SOURCE, '/etc/passwd'],
      [HighlightAssetKind.SOURCE, 'work/j1/.hidden'],
      [HighlightAssetKind.SOURCE, 'work/j1/a/b/c/d/e.mkv'],
    ];
    for (const [kind, path] of refused) {
      expect(() => highlightAssetPath(ROOT, 'j1', kind, path), path).toThrow();
    }
    expect(() => highlightRelativePath(ROOT, ROOT)).toThrow();
    expect(() => highlightRelativePath(ROOT, `${ROOT}-sibling/x`)).toThrow();
  });
});

describe('ffprobe formats (attack review item 5)', () => {
  const whitelist = (args: string[]): string => args[args.indexOf('-format_whitelist') + 1] ?? '';

  it('a download is probed with the full list, an upload only with mp4/mov and matroska/webm', () => {
    expect(whitelist(highlightFfprobeArgs('/v/a.mkv'))).toBe('mov,matroska,webm,mpegts,flv,wav');
    expect(whitelist(highlightUploadFfprobeArgs('/v/a.bin'))).toBe('mov,matroska,webm');
  });

  it('the upload probe keeps the protocol whitelist and writes -i once, after both whitelists', () => {
    const args = highlightUploadFfprobeArgs('/v/a.bin');
    expect(args.filter((arg) => arg === '-i')).toHaveLength(1);
    expect(args.indexOf('-protocol_whitelist')).toBeLessThan(args.indexOf('-i'));
    expect(args.indexOf('-format_whitelist')).toBeLessThan(args.indexOf('-i'));
    expect(args[args.indexOf('-protocol_whitelist') + 1]).toBe('file');
    expect(args.at(-1)).toBe('/v/a.bin');
  });
});

describe('ffmpeg arguments', () => {
  const source = '/v/work/j/source.mkv';
  const all = [
    highlightFfprobeArgs(source),
    highlightAudioArgs(source, '/v/out', 2, null),
    highlightAudioArgs(source, '/v/out', 2, { startMs: 1000, endMs: 3500 }),
    highlightFrameArgs(source, '/v/out', 2, 1000, 640),
    highlightSheetArgs(
      source,
      '/v/p',
      2,
      { startMs: 0, endMs: 9000 },
      HIGHLIGHT_SWEEP_SHEET_LAYOUT,
    ),
    highlightScanArgs({
      source,
      threads: 2,
      startMs: 300_000,
      endMs: 600_000,
      hasAudio: true,
      sheets: { layout: HIGHLIGHT_SWEEP_SHEET_LAYOUT, outputPattern: '/v/p' },
    }),
  ];

  it('limits EVERY input to local files and real containers', () => {
    for (const args of all) {
      const inputs = args.flatMap((value, index) => (value === '-i' ? [index] : []));
      expect(inputs).toHaveLength(1);
      for (const index of inputs) {
        expect(args.slice(index - 4, index)).toEqual([
          '-protocol_whitelist',
          'file',
          '-format_whitelist',
          'mov,matroska,webm,mpegts,flv,wav',
        ]);
        expect(args[index + 1]).toBe(source);
      }
    }
  });

  it('seeks before the input and decodes the source once in a scan with sheets', () => {
    const scan = all.at(-1)!;
    expect(scan.indexOf('-ss')).toBeLessThan(scan.indexOf('-i'));
    expect(scan.filter((value) => value === '-i')).toHaveLength(1);
    const graph = scan[scan.indexOf('-filter_complex') + 1]!;
    expect(graph).toContain('split=2');
    expect(graph).toContain('tile=4x4');
    expect(graph).toContain('ebur128');
  });

  it('leaves the audio chain out when there is no audio', () => {
    const args = highlightScanArgs({
      source,
      threads: 1,
      startMs: 0,
      endMs: 1000,
      hasAudio: false,
      sheets: null,
    });
    expect(args.join(' ')).not.toContain('0:a');
    expect(args.join(' ')).not.toContain('tile=');
  });
});

describe('yt-dlp arguments', () => {
  const download = highlightDownloadArgs({
    proxyUrl: 'http://127.0.0.1:5',
    watchUrl: YOUTUBE,
    directory: '/v/work/j/download.part-1',
    maxBytes: 8n * GIB,
    maxHeight: 1080,
    variant: [],
  });
  const probe = highlightProbeArgs({
    proxyUrl: 'http://127.0.0.1:5',
    watchUrl: YOUTUBE,
    maxHeight: 1080,
    variant: [],
  });

  it.each([
    ['download', download],
    ['probe', probe],
  ])('%s: the guard is the route, generic stays off, the URL comes after --', (_name, args) => {
    expect(args.slice(0, 2)).toEqual(['--proxy', 'http://127.0.0.1:5']);
    expect(args.slice(-2)).toEqual(['--', YOUTUBE]);
    for (const flag of [
      '--no-config',
      '--no-plugin-dirs',
      '--no-remote-components',
      '--no-cookies',
      '--no-playlist',
    ]) {
      expect(args).toContain(flag);
    }
    expect(args[args.indexOf('--use-extractors') + 1]).toBe('default,-generic');
    for (const forbidden of ['--exec', '--netrc', '--cookies', '--enable-file-urls']) {
      expect(args).not.toContain(forbidden);
    }
    expect(args[args.indexOf('--format') + 1]).toContain("protocol~='^(https?|m3u8");
    expect(args[args.indexOf('--format-sort') + 1]).toBe('res:1080,vcodec:h264,acodec:aac');
  });

  it('download: fails on a missing fragment and keeps ffmpeg off the network', () => {
    expect(download).toContain('--abort-on-unavailable-fragments');
    expect(download).toContain('ffmpeg_i:-protocol_whitelist file,crypto,data');
    expect(download).not.toContain('--no-part');
    expect(download[download.indexOf('--max-filesize') + 1]).toBe((8n * GIB).toString());
    const steps = download.flatMap((value, index) =>
      value === '--postprocessor-args' ? [download[index + 1]!] : [],
    );
    // yt-dlp ignores any other spelling of the key (checked on its real command lines).
    for (const value of steps) {
      expect(value).toMatch(/^[A-Za-z0-9]+\+ffmpeg_i:-protocol_whitelist file -format_whitelist /u);
    }
    expect(steps.map((value) => value.split('+')[0])).toEqual(
      expect.arrayContaining(['Merger', 'FixupM3u8', 'FixupM4a']),
    );
  });

  it('tries other player clients for YouTube only', () => {
    expect(highlightYtdlpVariants(YOUTUBE).length).toBeGreaterThan(1);
    expect(highlightYtdlpVariants('https://vimeo.com/76979871')).toEqual([[]]);
  });

  it('download: prints no progress (it would fill the capped stdout) and notes the size', () => {
    expect(download).toContain('--no-progress');
    expect(download).not.toContain('--progress');
    expect(download.filter((value) => value === '--print')).toHaveLength(1);
    expect(download[download.indexOf('--print-to-file') + 2]).toContain('expected-bytes.txt');
  });

  it('measures progress from the folder against the written size, never above 95%', () => {
    expect(highlightDownloadProgress(50n, '100\n')).toBe(0.5);
    expect(highlightDownloadProgress(500n, '100\n')).toBe(0.95);
    expect(highlightDownloadProgress(50n, 'NA\n')).toBeNull();
    expect(highlightDownloadProgress(50n, null)).toBeNull();
  });
});

describe('download watchdog', () => {
  const limits = { maxBytes: GIB, minFreeBytes: GIB };
  const sample = { directoryBytes: 10n, wireBytes: 10n, freeBytes: 5n * GIB, now: 1000 };
  const start = { progressKey: '', progressAt: 0 };

  it('stops on low free space, on an oversized folder and on a stall', () => {
    expect(judgeHighlightDownload(start, { ...sample, freeBytes: 1n }, limits).errorCode).toBe(
      HighlightErrorCode.HIGHLIGHT_DISK_UNAVAILABLE,
    );
    expect(
      judgeHighlightDownload(start, { ...sample, directoryBytes: 3n * GIB }, limits).errorCode,
    ).toBe(HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE);
    const first = judgeHighlightDownload(start, sample, limits);
    expect(first.errorCode).toBeNull();
    expect(judgeHighlightDownload(first.state, { ...sample, now: 181_001 }, limits).errorCode).toBe(
      HighlightErrorCode.HIGHLIGHT_SOURCE_STALLED,
    );
    expect(
      judgeHighlightDownload(first.state, { ...sample, wireBytes: 11n, now: 181_001 }, limits)
        .errorCode,
    ).toBeNull();
  });

  it('allows some overhead on the wire', () => {
    expect(highlightWireCap(GIB)).toBeGreaterThan(GIB);
  });
});

describe('probe output', () => {
  const line = (info: Record<string, unknown>): string =>
    `${JSON.stringify({
      id: 'x',
      title: 'A match',
      duration: 600,
      live_status: 'not_live',
      extractor_key: 'Youtube',
      width: 1920,
      height: 1080,
      vcodec: 'avc1',
      ...info,
    })}\n`;
  const code = (info: Record<string, unknown>) =>
    parseHighlightProbeOutput(line(info), 3600).errorCode;

  it('reads a finished video, a portrait one included', () => {
    const result = parseHighlightProbeOutput(
      line({ width: 1080, height: 1920, filesize_approx: 1000 }),
      3600,
    );
    expect(result.facts).toMatchObject({ durationMs: 600_000, width: 1080, reportedBytes: 1000 });
    expect(parseHighlightProbeOutput(line({ tbr: 8 }), 3600).facts?.reportedBytes).toBe(600_000);
    expect(parseHighlightProbeOutput(line({}), 3600).facts?.reportedBytes).toBeNull();
    expect(code({ live_status: 'was_live' })).toBeNull();
  });

  it('refuses every unfinished, unsuitable or too long source', () => {
    const cases: [Record<string, unknown>, HighlightErrorCode][] = [
      [{ live_status: 'is_live' }, HighlightErrorCode.HIGHLIGHT_SOURCE_IS_LIVE],
      [{ live_status: null, is_live: true }, HighlightErrorCode.HIGHLIGHT_SOURCE_IS_LIVE],
      [{ live_status: 'is_upcoming' }, HighlightErrorCode.HIGHLIGHT_SOURCE_UPCOMING],
      [{ live_status: 'post_live' }, HighlightErrorCode.HIGHLIGHT_SOURCE_STILL_PROCESSING],
      [{ vcodec: 'none' }, HighlightErrorCode.HIGHLIGHT_SOURCE_NO_VIDEO],
      [{ duration: null }, HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED],
      [{ duration: 'NaN' }, HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED],
      [{ duration: 3601 }, HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LONG],
      [
        { live_status: null, extractor_key: 'HuyaLive' },
        HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED,
      ],
      [{ _type: 'playlist' }, HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED],
    ];
    for (const [info, expected] of cases) expect(code(info), JSON.stringify(info)).toBe(expected);
  });

  it('refuses a playlist (two lines), garbage and silence', () => {
    expect(parseHighlightProbeOutput(`${line({})}${line({})}`, 3600).errorCode).toBe(
      HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED,
    );
    for (const output of ['', 'NA\n', '[1]\n', '{bad\n']) {
      expect(parseHighlightProbeOutput(output, 3600).errorCode).toBe(
        HighlightErrorCode.HIGHLIGHT_SOURCE_FAILED,
      );
    }
  });

  it('cleans the title', () => {
    const facts = parseHighlightProbeOutput(
      line({ title: `a\u0000\u202Eb\u2028c ${'z'.repeat(500)}` }),
      3600,
    ).facts;
    expect(facts?.title?.startsWith('a b c z')).toBe(true);
    expect([...(facts?.title ?? '')].length).toBeLessThanOrEqual(200);
  });
});

describe('yt-dlp errors', () => {
  const classify = (line: string, url = 'https://vimeo.com/1') =>
    highlightYtdlpErrorCode(url, [line]);

  it('maps known phrases and never guesses', () => {
    const cases: [string, HighlightErrorCode][] = [
      // The word "webpage" is not "age".
      [
        'ERROR: Unable to download webpage: HTTP Error 404: Not Found',
        HighlightErrorCode.HIGHLIGHT_SOURCE_NOT_FOUND,
      ],
      [
        'ERROR: Unable to download webpage: HTTP Error 429',
        HighlightErrorCode.HIGHLIGHT_SOURCE_RATE_LIMITED,
      ],
      ['ERROR: Sign in to confirm your age', HighlightErrorCode.HIGHLIGHT_SOURCE_LOGIN_REQUIRED],
      [
        "ERROR: Sign in to confirm you're not a bot. Use --cookies",
        HighlightErrorCode.HIGHLIGHT_SOURCE_SERVER_BLOCKED,
      ],
      [
        'ERROR: This video is only available for registered users',
        HighlightErrorCode.HIGHLIGHT_SOURCE_LOGIN_REQUIRED,
      ],
      [
        'ERROR: This video is not available in your country',
        HighlightErrorCode.HIGHLIGHT_SOURCE_GEO_BLOCKED,
      ],
      // Vimeo, measured from the dev container on 2026-11-29.
      [
        'ERROR: [vimeo] 1: The web client only works when logged-in. Use --cookies, --netrc to provide account credentials',
        HighlightErrorCode.HIGHLIGHT_SOURCE_LOGIN_REQUIRED,
      ],
      ['ERROR: This video is DRM protected', HighlightErrorCode.HIGHLIGHT_SOURCE_ENCRYPTED],
      ['ERROR: Unsupported URL: x', HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED],
      [
        'ERROR: fragment 3 not found, unable to continue',
        HighlightErrorCode.HIGHLIGHT_SOURCE_INCOMPLETE,
      ],
      ['ERROR: The read operation timed out', HighlightErrorCode.HIGHLIGHT_SOURCE_TIMEOUT],
      ['ERROR: something new', HighlightErrorCode.HIGHLIGHT_SOURCE_FAILED],
      [
        'File is larger than max-filesize (9 > 1). Aborting.',
        HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE,
      ],
      [
        'x does not pass filter (!is_live), skipping ..',
        HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LONG,
      ],
    ];
    for (const [line, expected] of cases) expect(classify(line), line).toBe(expected);
  });

  it('reads a blocked IP address (TikTok) as a server block, not a missing video', () => {
    const line = 'ERROR: [TikTok] 123: Your IP address is blocked from accessing this post';
    expect(classify(line, 'https://www.tiktok.com/@a/video/123')).toBe(
      HighlightErrorCode.HIGHLIGHT_SOURCE_SERVER_BLOCKED,
    );
  });

  it('reads a withheld YouTube format as a server block', () => {
    const line = 'ERROR: [youtube] x: Requested format is not available';
    expect(classify(line, YOUTUBE)).toBe(HighlightErrorCode.HIGHLIGHT_SOURCE_SERVER_BLOCKED);
    expect(classify(line)).toBe(HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED);
  });
});

describe('source links', () => {
  it('builds the canonical URL and an identity from the registry', () => {
    const { url, resolution } = parseHighlightSource(' https://youtu.be/jNQXAC9IVRw?t=3 ');
    const source = toHighlightSource(url, resolution);
    expect(source.watchUrl).toBe(YOUTUBE);
    expect(source.sourceIdentity).toMatch(/^[\da-f]{64}$/u);
  });

  it.each([
    'file:///etc/passwd',
    'ftp://youtube.com/x',
    'https://user:pw@www.youtube.com/watch?v=jNQXAC9IVRw',
    'https://evil.example/video.m3u8',
    'http://169.254.169.254/latest',
    'http://claw-pg-live:5432/',
    'https://discord.gg/abc',
    '--exec=id',
    `https://www.youtube.com/watch?v=jNQXAC9IVRw&x=${'a'.repeat(2100)}`,
  ])('refuses %j', (raw) => {
    expect(() => parseHighlightSource(raw)).toThrow(
      HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED,
    );
  });

  it('a tool only ever gets a plain https URL', () => {
    expect(isHighlightWatchUrl(YOUTUBE)).toBe(true);
    expect(isHighlightWatchUrl('https://www.tiktok.com/@/video/7712514899993971462')).toBe(true);
    for (const bad of [
      'http://x.com/a',
      'https://x.com:5432/',
      'https://a@x.com/',
      'file:///a',
      '-J',
    ]) {
      expect(isHighlightWatchUrl(bad), bad).toBe(false);
    }
  });
});

describe('probe token', () => {
  const key = highlightProbeTokenKey('s'.repeat(40));
  const now = new Date('2026-11-29T10:00:00Z');
  const claims = {
    userId: 'user-1',
    sourceUrl: YOUTUBE,
    platform: 'YOUTUBE' as const,
    watchUrl: YOUTUBE,
    sourceIdentity: 'a'.repeat(64),
    durationMs: 1000,
    title: 'T',
    expiresAt: new Date(now.getTime() + 600_000),
  };
  const token = signHighlightProbeToken(claims, key)!;

  it('round-trips for its own user until it expires', () => {
    expect(readHighlightProbeTokenClaims(token, 'user-1', key, now)).toEqual(claims);
    expect(readHighlightProbeTokenClaims(token, 'user-2', key, now)).toBeNull();
    expect(readHighlightProbeTokenClaims(token, 'user-1', key, claims.expiresAt)).toBeNull();
  });

  it('refuses another key, a changed payload and junk', () => {
    const other = highlightProbeTokenKey('t'.repeat(40));
    expect(readHighlightProbeTokenClaims(token, 'user-1', other, now)).toBeNull();
    const [version, , signature] = token.split('.');
    const forged = Buffer.from(
      JSON.stringify({ ...claims, userId: 'user-2', expiresAtMs: claims.expiresAt.getTime() }),
    ).toString('base64url');
    for (const bad of [
      `${version}.${forged}.${signature}`,
      'h1..',
      'x',
      '',
      `${token}.x`,
      'h1.a.b',
    ]) {
      expect(readHighlightProbeTokenClaims(bad, 'user-2', key, now), bad).toBeNull();
    }
    expect(readHighlightProbeTokenClaims('a'.repeat(9000), 'user-1', key, now)).toBeNull();
  });

  it('fits 8192 characters for the longest URL and title, and refuses what cannot', () => {
    const long = `https://www.youtube.com/watch?v=jNQXAC9IVRw&x=${'a'.repeat(2000)}`;
    const largest = signHighlightProbeToken(
      {
        ...claims,
        userId: 'u'.repeat(128),
        sourceUrl: long,
        watchUrl: long,
        title: '😀'.repeat(200),
      },
      key,
    );
    expect(largest).not.toBeNull();
    expect(largest!.length).toBeLessThanOrEqual(8192);
    expect(signHighlightProbeToken({ ...claims, title: 'x'.repeat(9000) }, key)).toBeNull();
  });
});

describe('disk budget', () => {
  it('estimates from the site size or a high rate, with a margin', () => {
    expect(highlightSourceBytesEstimate(1000, 1000)).toBe(1200n);
    expect(highlightSourceBytesEstimate(3_600_000, null)).toBeGreaterThan(4n * GIB);
  });

  it('reserves max(2 x estimate, estimate + scratch)', () => {
    expect(highlightReservationBytes(8n * GIB, 60_000)).toBe(16n * GIB);
    expect(highlightReservationBytes(100n, 60_000)).toBe(100n + GIB);
  });

  it('never counts a downloaded source twice', () => {
    expect(
      highlightDiskTotals(
        [{ jobId: 'a', reservedBytes: 10n }],
        [
          { jobId: 'a', bytes: 4n },
          { jobId: 'b', bytes: 3n },
        ],
      ),
    ).toEqual({ usedBytes: 13n, unwrittenBytes: 6n });
  });

  it('admits inside the budget and above the free floor, replacing the job own reservation', () => {
    const base = {
      jobId: 'a',
      bytes: 50n,
      budgetBytes: 100n,
      minFreeBytes: 20n,
      freeBytes: 200n,
      reservations: [
        { jobId: 'a', reservedBytes: 90n },
        { jobId: 'b', reservedBytes: 40n },
      ],
      assets: [],
    };
    // The old 90 of job a is replaced by the new 50: 50 + 40 of the 100 budget.
    expect(highlightDiskAdmits(base)).toBe(true);
    expect(highlightDiskAdmits({ ...base, bytes: 61n })).toBe(false);
    // 90 unwritten bytes must leave 20 free.
    expect(highlightDiskAdmits({ ...base, freeBytes: 110n })).toBe(true);
    expect(highlightDiskAdmits({ ...base, freeBytes: 109n })).toBe(false);
  });
});

describe('media checks', () => {
  const info = {
    durationMs: 600_000,
    width: 1920,
    height: 1080,
    framesPerSecond: 30,
    videoCodec: 'h264',
    audioCodec: 'aac',
    hasVideo: true,
    hasAudio: true,
    bytes: 10n,
  };
  const limits = { expectedMs: 600_000, maxSeconds: 3600, maxHeight: 1080 };

  it('accepts a portrait 1080p file and refuses what is not usable', () => {
    expect(highlightSourceFileError(info, limits)).toBeNull();
    expect(highlightSourceFileError({ ...info, width: 1080, height: 1920 }, limits)).toBeNull();
    const cases: [Partial<typeof info>, HighlightErrorCode][] = [
      [{ hasVideo: false }, HighlightErrorCode.HIGHLIGHT_SOURCE_NO_VIDEO],
      [{ durationMs: 590_000 }, HighlightErrorCode.HIGHLIGHT_SOURCE_INCOMPLETE],
      [{ durationMs: 3_700_000 }, HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LONG],
      [{ width: 3840, height: 2160 }, HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE],
      [{ width: 20_000, height: 1080 }, HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE],
      [{ framesPerSecond: 1000 }, HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE],
    ];
    for (const [change, expected] of cases) {
      expect(highlightSourceFileError({ ...info, ...change }, limits)).toBe(expected);
    }
  });

  it('maps a sheet index to its source range, clipped at the end', () => {
    const range = { startMs: 300_000, endMs: 330_000 };
    expect(highlightSheetFile(1, 'p', HIGHLIGHT_SWEEP_SHEET_LAYOUT, range)).toEqual({
      index: 1,
      path: 'p',
      startMs: 308_000,
      endMs: 316_000,
    });
    expect(highlightSheetFile(3, 'p', HIGHLIGHT_SWEEP_SHEET_LAYOUT, range)).toMatchObject({
      startMs: 324_000,
      endMs: 330_000,
    });
  });

  // ADR-237 amendment 2026-12-13: the sweep sees twice the frames, 2 a second, so a sheet is 8 s of source.
  it('samples the sweep twice as densely as before, inside the 300 KB sheet cell budget', () => {
    const layout = HIGHLIGHT_SWEEP_SHEET_LAYOUT;
    expect(layout).toMatchObject({ fps: 2, columns: 4, rows: 4, cellWidth: 320, cellHeight: 180 });
    expect(highlightSheetFilters(layout)).toContain('fps=2');
    expect(highlightSheetFilters(layout)).toContain('tile=4x4');
    // 16 frames a sheet, 2 a second: 8 s a sheet, twice the sheets a 300 s SCAN bucket made at 1 fps.
    expect(highlightSheetCount(layout, 300_000)).toBe(38);
    expect(highlightSheetCount({ ...layout, fps: 1 }, 300_000)).toBe(19);
    // A whole 6 h source in one call would be too many sheets: SCAN stays in 300 s buckets.
    expect(() => assertHighlightLayout(layout, 21_600_000)).toThrow();
    expect(() => assertHighlightLayout(layout, 300_000)).not.toThrow();
  });

  it('bounds layouts and frame requests', () => {
    const layout = HIGHLIGHT_SWEEP_SHEET_LAYOUT;
    expect(() => assertHighlightLayout(layout, 300_000)).not.toThrow();
    for (const bad of [{ fps: 100 }, { columns: 9 }, { cellWidth: 321 }, { cellHeight: 4000 }]) {
      expect(() => assertHighlightLayout({ ...layout, ...bad }, 300_000)).toThrow();
    }
    const frames = {
      sourcePath: 's',
      outputDirectory: 'o',
      generation: 1,
      timestampsMs: [0],
      width: 640,
    };
    expect(() => assertHighlightFrameRequest(frames)).not.toThrow();
    for (const bad of [
      { width: 0 },
      { timestampsMs: [-1] },
      { timestampsMs: Array(601).fill(0) },
    ]) {
      expect(() => assertHighlightFrameRequest({ ...frames, ...bad })).toThrow();
    }
  });

  it('reads ffprobe: rotation swaps the sides and a cover picture is not a video', () => {
    const parsed = parseHighlightFfprobe(
      JSON.stringify({
        streams: [
          { codec_type: 'video', codec_name: 'mjpeg', disposition: { attached_pic: 1 } },
          {
            codec_type: 'video',
            codec_name: 'h264',
            width: 1920,
            height: 1080,
            avg_frame_rate: '30000/1001',
            side_data_list: [{ rotation: -90 }],
          },
          { codec_type: 'audio', codec_name: 'aac' },
        ],
        format: { duration: '12.5', format_name: 'mov' },
      }),
      9n,
    );
    expect(parsed).toMatchObject({ width: 1080, height: 1920, durationMs: 12_500, hasAudio: true });
    expect(parsed.framesPerSecond).toBeCloseTo(29.97, 2);
    for (const bad of ['', '{}', '{"streams":[],"format":{"duration":"N/A"}}']) {
      expect(() => parseHighlightFfprobe(bad, 1n)).toThrow(
        HighlightErrorCode.HIGHLIGHT_SOURCE_UNREADABLE,
      );
    }
  });

  it('reads each stream length: an MP4 track duration, a Matroska tag, nothing when neither is stated', () => {
    const probe = (video: object, audio: object): ReturnType<typeof parseHighlightFfprobe> =>
      parseHighlightFfprobe(
        JSON.stringify({
          streams: [
            { codec_type: 'video', codec_name: 'h264', width: 1280, height: 720, ...video },
            { codec_type: 'audio', codec_name: 'aac', ...audio },
          ],
          format: { duration: '5914.069456', format_name: 'mov,mp4' },
        }),
        1n,
      );
    // The vendor's file of 2026-12-13: 983 s of picture under 5914 s of sound.
    expect(probe({ duration: '983.266667' }, { duration: '5914.069456' })).toMatchObject({
      durationMs: 5_914_069,
      videoDurationMs: 983_267,
      audioDurationMs: 5_914_069,
    });
    expect(
      probe({ tags: { DURATION: '01:38:34.069000000' } }, { tags: { DURATION: '00:00:07.5' } }),
    ).toMatchObject({ videoDurationMs: 5_914_069, audioDurationMs: 7500 });
    for (const unstated of [
      {},
      { duration: 'N/A' },
      { tags: { DURATION: 'soon' } },
      { duration: '0' },
    ]) {
      expect(probe(unstated, unstated)).toMatchObject({
        videoDurationMs: null,
        audioDurationMs: null,
      });
    }
  });

  it('refuses a file whose picture or sound stops before the length it was priced from', () => {
    const whole = { ...info, videoDurationMs: 600_000, audioDurationMs: 599_000 };
    expect(highlightSourceFileError(whole, limits)).toBeNull();
    expect(highlightSourceFileError({ ...whole, videoDurationMs: null }, limits)).toBeNull();
    expect(highlightSourceFileError({ ...whole, videoDurationMs: 98_327 }, limits)).toBe(
      HighlightErrorCode.HIGHLIGHT_SOURCE_INCOMPLETE,
    );
    expect(highlightSourceFileError({ ...whole, audioDurationMs: 300_000 }, limits)).toBe(
      HighlightErrorCode.HIGHLIGHT_SOURCE_INCOMPLETE,
    );
    // Inside the tolerance (5 s or 0.5%): a few missing frames at the end are not a broken file.
    expect(highlightSourceFileError({ ...whole, videoDurationMs: 596_000 }, limits)).toBeNull();
  });
});

describe('scan buckets and parser', () => {
  it('plans one unit per 300 seconds, a short tail joining the last', () => {
    expect(highlightScanUnits(299_000)).toHaveLength(1);
    expect(highlightScanUnits(600_500)).toHaveLength(2);
    expect(highlightScanUnits(602_000)).toHaveLength(3);
    expect(highlightScanRange(1, 600_500, 600_400)).toEqual({ startMs: 300_000, endMs: 600_400 });
    expect(highlightScanRange(0, 600_500, 600_400)).toEqual({ startMs: 0, endMs: 300_000 });
    expect(highlightScanRange(2, 900_000, 600_200)).toBeNull();
  });

  it('folds the filter lines into seconds numbered from the bucket start', () => {
    // Line shapes captured from ffmpeg 5.1.9 in the live-service container (2026-11-29).
    const parser = createHighlightScanParser(4000);
    for (const line of [
      'Input #0, matroska,webm, from x:',
      '    title : [scdet @ 0x1] lavfi.scd.score: 9, lavfi.scd.time: 0.5',
      '[Parsed_metadata_6 @ 0x5d] frame:0    pts:23      pts_time:0.023',
      '[Parsed_metadata_6 @ 0x5d] lavfi.scd.mafd=2.000',
      '[Parsed_metadata_6 @ 0x5d] frame:1    pts:63      pts_time:0.063',
      '[Parsed_metadata_6 @ 0x5d] lavfi.scd.mafd=4.000',
      '[Parsed_ametadata_12 @ 0x5d] frame:0    pts:0       pts_time:0',
      '[Parsed_ametadata_12 @ 0x5d] lavfi.r128.M=-22.000',
      '[scdet @ 0x5d] lavfi.scd.score: 42.563, lavfi.scd.time: 1.023',
      '[silencedetect @ 0x5d] silence_start: 2.1',
      '[freezedetect @ 0x5d] lavfi.freezedetect.freeze_start: 1.9',
      '[freezedetect @ 0x5d] lavfi.freezedetect.freeze_end: 2.4',
      '[blackdetect @ 0x5d] black_start:3 black_end:3.9 black_duration:0.9',
      '[Parsed_metadata_6 @ 0x5d] frame:99    pts:3950      pts_time:3.95',
    ]) {
      parser.push(line);
    }
    const seconds = parser.signals(300);
    expect(seconds.map((s) => s.second)).toEqual([300, 301, 302, 303]);
    expect(seconds[0]).toMatchObject({ motion: 3, loudnessLufs: -22, cuts: 0, speech: null });
    expect(seconds[1]).toMatchObject({ motion: null, loudnessLufs: null, cuts: 1, frozen: false });
    expect(seconds.map((s) => s.silent)).toEqual([false, false, true, true]);
    expect(seconds.map((s) => s.black)).toEqual([false, false, false, true]);
    expect(parser.coveredMs()).toBe(3950);
    parser.push('[Parsed_ametadata_12 @ 0x5d] frame:9    pts:0       pts_time:3.2');
    parser.push('[Parsed_ametadata_12 @ 0x5d] lavfi.r128.M=-159.460');
    expect(parser.signals(0)[3]?.loudnessLufs).toBe(-70);
  });
});
