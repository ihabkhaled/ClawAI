/* eslint-disable security/detect-non-literal-fs-filename -- temp files of the fake tools */
import 'reflect-metadata';

import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { MediaLinkFailureCode } from '@claw/shared-types';

import { AppConfig } from '../../../app/config/app.config';
import type * as ProcessUtility from '../../../common/utilities/process.utility';
import { PlatformMediaFileStoreClient } from '../clients/platform-media-file-store.client';
import { MediaLinkError } from '../../media-links/errors/media-link.error';
import { platformMediaSettings } from '../../tunable-settings/settings/platform-media.settings';
import { platformMediaDeliverSchema } from '../dto/platform-media.dto';
import { PlatformMediaFormat } from '../enums/platform-media-format.enum';
import { PlatformMediaRefusal } from '../enums/platform-media-refusal.enum';
import { PlatformMediaConvertManager } from '../managers/platform-media-convert.manager';
import { PlatformMediaService } from '../services/platform-media.service';
import {
  PLATFORM_MEDIA_LOCALES,
  PLATFORM_MEDIA_TRANSLATIONS,
  platformMediaMessage,
} from '../utilities/platform-media-translations';

const { tools } = vi.hoisted(() => ({
  tools: {
    calls: [] as Array<{ command: string; args: string[] }>,
    probes: [] as string[],
    /** What ffmpeg reports for each "play it to the end" run, in order. */
    played: [] as string[],
    ffmpegExit: 0,
    outputBytes: 100,
  },
}));

vi.mock('../../../common/utilities/process.utility', async (importOriginal) => {
  const original = await importOriginal<typeof ProcessUtility>();
  return {
    ...original,
    runBoundedProcess: vi.fn(async (command: string, args: string[]) => {
      tools.calls.push({ command, args });
      if (command === 'ffmpeg' && args.at(-1) === '-') {
        return { exitCode: 0, stdout: Buffer.from(tools.played.shift() ?? ''), stderrTail: '' };
      }
      if (command === 'ffmpeg') {
        writeFileSync(args.at(-1) ?? '', Buffer.alloc(tools.outputBytes, 1));
        return { exitCode: tools.ffmpegExit, stdout: Buffer.alloc(0), stderrTail: '' };
      }
      return { exitCode: 0, stdout: Buffer.from(tools.probes.shift() ?? ''), stderrTail: '' };
    }),
  };
});

const YOUTUBE = 'https://www.youtube.com/watch?v=jNQXAC9IVRw';
const probed = (duration: number, types: string[] = ['audio', 'video']): string =>
  JSON.stringify({
    format: { duration: String(duration) },
    streams: types.map((codec_type) => ({ codec_type, duration: String(duration) })),
  });

const overrides = new Map<string, unknown>();
let facts: { durationSeconds: number | null };
let imageUrl: string | null;
let counted: number | null;

const gate = {
  assertEnabled: vi.fn(async () => {
    await Promise.resolve();
  }),
  assertDownloadAllowed: vi.fn(async () => false),
  countStoredBytes: vi.fn(async () => {
    await Promise.resolve();
  }),
};
const probes = { probe: vi.fn(async () => ({ facts, imageUrl, variant: [] as string[] })) };
const downloads = {
  download: vi.fn(async (request: { directory: string; variant: string[] }) => {
    const path = join(request.directory, 'media.18.mp4');
    writeFileSync(path, 'x');
    return [path];
  }),
};
const assembler = {
  assemble: vi.fn(async (paths: string[]) => ({ path: paths[0], extension: 'mp4' })),
};
const stored = vi.fn(async (_url: string, _init: RequestInit) =>
  Response.json({ fileId: 'file-1' }, { status: 201 }),
);
const storedBody = (): unknown => JSON.parse(String(stored.mock.calls[0]?.[1].body));
const files = {
  // file-service extracts and transcribes what comes through here, on the user's credit.
  store: vi.fn(async () => 'charged'),
  remove: vi.fn(async () => {
    await Promise.resolve();
  }),
};
const descriptions = {
  describe: vi.fn(async () => ({ items: [{ description: { title: 'Zoo', transcript: [] } }] })),
};

function service(): PlatformMediaService {
  const settings = {
    get: (definition: { key: string; default: unknown }) =>
      overrides.has(definition.key) ? overrides.get(definition.key) : definition.default,
  };
  return new PlatformMediaService(
    settings as never,
    gate as never,
    { count: vi.fn(async () => counted) } as never,
    { follow: vi.fn(async (resolution: unknown) => resolution) } as never,
    probes as never,
    downloads as never,
    assembler as never,
    new PlatformMediaConvertManager(),
    descriptions as never,
    files as never,
    new PlatformMediaFileStoreClient(),
  );
}

const ask = (
  extra: Record<string, unknown> = {},
  on = service(),
  caller: AbortSignal = new AbortController().signal,
) =>
  on.deliver(
    platformMediaDeliverSchema.parse({
      userId: 'user-1',
      url: YOUTUBE,
      format: 'mp3',
      rightsConfirmed: true,
      ...extra,
    }),
    caller,
  );

const refusalOf = async (extra: Record<string, unknown> = {}) => {
  const reply = await ask(extra);
  if (reply.ok) throw new Error('expected a refusal');
  return reply;
};

const ffmpegArgs = (): string[] =>
  tools.calls.find((call) => call.command === 'ffmpeg' && call.args.at(-1) !== '-')?.args ?? [];

/** ffprobe's answer when a container leaves lengths out: `null` is "the header does not say". */
const partly = (
  duration: number | null,
  streams: Array<[type: string, duration: number | null]>,
): string => {
  const length = (value: number | null) => (value === null ? {} : { duration: String(value) });
  return JSON.stringify({
    format: length(duration),
    streams: streams.map(([codec_type, own]) => ({ codec_type, ...length(own) })),
  });
};
const played = (...seconds: number[]): string[] =>
  seconds.map(
    (value) =>
      `out_time_us=N/A\nprogress=continue\nout_time_us=${String(value * 1_000_000)}\nout_time=x\nprogress=end\n`,
  );

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('fetch', stored);
  vi.spyOn(AppConfig, 'get').mockReturnValue({
    FILE_SERVICE_URL: 'https://file-service:4005',
    INTER_SERVICE_AUTH_TOKEN: 'x'.repeat(32),
  } as never);
  overrides.clear();
  facts = { durationSeconds: 30 };
  imageUrl = null;
  counted = 1;
  tools.calls.length = 0;
  tools.probes = [probed(30), probed(30, ['audio'])];
  tools.played = [];
  tools.ffmpegExit = 0;
  tools.outputBytes = 100;
});

describe('platform media hand-back', () => {
  it('is on by default and hands back an mp3 with provenance and summary text', async () => {
    expect(platformMediaSettings.settings.enabled.default).toBe(true);
    const reply = await ask();
    expect(reply).toMatchObject({
      ok: true,
      fileId: 'file-1',
      format: 'mp3',
      durationSeconds: 30,
      provenance: { origin: 'platform' },
      summarySource: { title: 'Zoo' },
    });
    expect(ffmpegArgs()).toContain('-format_whitelist');
    expect(ffmpegArgs()).toContain('-map_metadata');
    expect(ffmpegArgs().some((arg) => arg.startsWith('comment=claw:origin=platform'))).toBe(true);
    expect(downloads.download.mock.calls[0]?.[0]).toMatchObject({ maxSeconds: 300 });
    expect(downloads.download.mock.calls[0]?.[0].variant).toContain('--format');
    expect(storedBody()).toEqual({
      userId: 'user-1',
      mimeType: 'audio/mpeg',
      filename: expect.stringMatching(/\.mp3$/),
      base64Data: Buffer.alloc(100, 1).toString('base64'),
      provenance: {
        origin: 'platform',
        platform: 'YOUTUBE',
        sourceHash: expect.stringMatching(/^[0-9a-f]{16}$/),
      },
    });
  });

  it.each([
    ['mp3', 'store-generated-audio', ['audio']],
    ['m4a', 'store-generated-audio', ['audio']],
    ['mp4', 'store-generated-video', ['audio', 'video']],
  ])('stores %s where no paid transcription starts', async (format, route, tracks) => {
    tools.probes = [probed(30), probed(30, tracks)];
    expect(await ask({ format })).toMatchObject({ ok: true, fileId: 'file-1' });
    expect(stored).toHaveBeenCalledTimes(1);
    expect(stored.mock.calls[0]?.[0]).toBe(
      `https://file-service:4005/api/v1/internal/files/${route}`,
    );
    expect(files.store).not.toHaveBeenCalled();
  });

  it.each([
    [422, { code: 'FILE_REJECTED' }, PlatformMediaRefusal.UNSAFE_FILE],
    [400, { code: 'FILE_TOO_LARGE' }, PlatformMediaRefusal.TOO_LARGE],
    [503, { code: 'ANTIVIRUS_UNAVAILABLE' }, PlatformMediaRefusal.UNAVAILABLE],
    [201, { fileId: '' }, PlatformMediaRefusal.UNAVAILABLE],
  ])('answers a store reply of %i %o as %s', async (status, body, code) => {
    stored.mockResolvedValueOnce(Response.json(body, { status }));
    expect((await refusalOf()).code).toBe(code);
  });

  it('holds video to 60 s and 720p', async () => {
    tools.probes = [probed(30), probed(30)];
    await ask({ format: 'mp4' });
    expect(downloads.download.mock.calls[0]?.[0]).toMatchObject({ maxSeconds: 60, variant: [] });
    expect(ffmpegArgs()).toContain('scale=-2:min(720\\,trunc(ih/2)*2)');
  });

  it('gives libx264 an even height when an admin sets an odd one', async () => {
    overrides.set(platformMediaSettings.settings.maxVideoHeight.key, 721);
    tools.probes = [probed(30), probed(30)];
    expect(await ask({ format: 'mp4' })).toMatchObject({ ok: true });
    expect(ffmpegArgs()).toContain('scale=-2:min(720\\,trunc(ih/2)*2)');
  });

  it.each([
    [platformMediaSettings.settings.enabled.key, PlatformMediaRefusal.DISABLED],
    [platformMediaSettings.settings.mp3Enabled.key, PlatformMediaRefusal.FORMAT_OFF],
  ])('refuses when %s is off, before reading anything', async (key, code) => {
    overrides.set(key, false);
    expect((await refusalOf()).code).toBe(code);
    expect(probes.probe).not.toHaveBeenCalled();
  });

  it('needs the rights confirmation', async () => {
    const reply = await refusalOf({ rightsConfirmed: false });
    expect(reply.code).toBe(PlatformMediaRefusal.RIGHTS_NOT_CONFIRMED);
    expect(probes.probe).not.toHaveBeenCalled();
  });

  it.each([
    'https://evil.example/watch?v=1',
    'file:///etc/passwd',
    'http://169.254.169.254/latest/meta-data',
    'https://youtube.com@127.0.0.1/x',
    '--exec=id',
  ])('refuses the hostile link %s without a probe', async (url) => {
    expect((await refusalOf({ url })).code).toBe(PlatformMediaRefusal.UNSUPPORTED_LINK);
    expect(probes.probe).not.toHaveBeenCalled();
  });

  it('refuses a long source with the number, before any download', async () => {
    facts = { durationSeconds: 301 };
    const reply = await refusalOf({ language: 'ar' });
    expect(reply).toMatchObject({ code: PlatformMediaRefusal.TOO_LONG, limit: 300 });
    expect(reply.message).toContain('300');
    expect(downloads.download).not.toHaveBeenCalled();
  });

  const CASES: Array<[string, () => void, PlatformMediaRefusal]> = [
    ['no length', () => (facts = { durationSeconds: null }), PlatformMediaRefusal.UNAVAILABLE],
    ['a picture post', () => (imageUrl = 'https://x/y.jpg'), PlatformMediaRefusal.NO_AUDIO_TRACK],
    ['the day used up', () => (counted = 21), PlatformMediaRefusal.LIMIT_REACHED],
    ['no counter', () => (counted = null), PlatformMediaRefusal.UNAVAILABLE],
    [
      'no sound',
      () => (tools.probes = [probed(9, ['video'])]),
      PlatformMediaRefusal.NO_AUDIO_TRACK,
    ],
    ['a broken download', () => (tools.probes = ['nope']), PlatformMediaRefusal.VERIFY_FAILED],
    ['ffmpeg failing', () => (tools.ffmpegExit = 1), PlatformMediaRefusal.VERIFY_FAILED],
    ['an empty output', () => (tools.outputBytes = 0), PlatformMediaRefusal.VERIFY_FAILED],
    [
      'a cut-short output',
      () => (tools.probes = [probed(30), probed(3, ['audio'])]),
      PlatformMediaRefusal.VERIFY_FAILED,
    ],
  ];

  it.each(CASES)('stores nothing for %s', async (_name, arrange, code) => {
    arrange();
    expect((await refusalOf()).code).toBe(code);
    expect(stored).not.toHaveBeenCalled();
  });

  const AUDIO_ENDS_EARLY: Array<[string, string, string[]]> = [
    [
      'MP4, which names the length of the sound',
      partly(20, [
        ['video', 20],
        ['audio', 14],
      ]),
      [],
    ],
    [
      'Matroska, which names only the file length',
      partly(20, [
        ['video', null],
        ['audio', null],
      ]),
      played(20, 14),
    ],
    [
      'a live-muxed WebM, which names no length at all',
      partly(null, [
        ['video', null],
        ['audio', null],
      ]),
      played(14),
    ],
  ];

  it.each(AUDIO_ENDS_EARLY)(
    'hands back sound that ends before the picture (%s)',
    async (_name, source, reports) => {
      for (const format of ['mp3', 'm4a']) {
        tools.probes = [source, probed(14.03, ['audio'])];
        tools.played = [...reports];
        expect(await ask({ format })).toMatchObject({ ok: true, durationSeconds: 14 });
      }
    },
  );

  it('hands back an mp4 of a source with no length in its header', async () => {
    tools.probes = [
      partly(null, [
        ['video', null],
        ['audio', null],
      ]),
      probed(6),
    ];
    tools.played = played(6);
    expect(await ask({ format: 'mp4' })).toMatchObject({ ok: true, durationSeconds: 6 });
  });

  it('holds the made file to the limit when the header gave no length', async () => {
    tools.probes = [
      partly(null, [
        ['video', null],
        ['audio', null],
      ]),
      probed(90),
    ];
    tools.played = played(6);
    expect((await refusalOf({ format: 'mp4' })).code).toBe(PlatformMediaRefusal.TOO_LONG);
    expect(files.store).not.toHaveBeenCalled();
  });

  const CUT_SHORT: Array<[string, string, string[], PlatformMediaRefusal]> = [
    [
      'sound cut inside its own length',
      partly(20, [
        ['video', 20],
        ['audio', 14],
      ]),
      [],
      PlatformMediaRefusal.VERIFY_FAILED,
    ],
    [
      'a Matroska download that stops early',
      partly(20, [
        ['video', null],
        ['audio', null],
      ]),
      played(8, 8),
      PlatformMediaRefusal.VERIFY_FAILED,
    ],
    [
      'no length and nothing playable',
      partly(null, [['audio', null]]),
      [],
      PlatformMediaRefusal.VERIFY_FAILED,
    ],
    [
      'no length and too long',
      partly(null, [['audio', null]]),
      played(303),
      PlatformMediaRefusal.TOO_LONG,
    ],
  ];

  it.each(CUT_SHORT)('still refuses %s', async (_name, source, reports, code) => {
    tools.probes = [source, probed(8, ['audio'])];
    tools.played = [...reports];
    expect((await refusalOf()).code).toBe(code);
    expect(stored).not.toHaveBeenCalled();
  });

  it('refuses an output over the byte limit with the number', async () => {
    overrides.set(platformMediaSettings.settings.maxAudioBytes.key, 1_048_576);
    tools.outputBytes = 1_048_577;
    expect(await refusalOf()).toMatchObject({ code: PlatformMediaRefusal.TOO_LARGE, limit: 1 });
    expect(stored).not.toHaveBeenCalled();
  });

  const NAMED_LIMITS: Array<[string, () => void, PlatformMediaRefusal, number]> = [
    [
      'a download over the shared cap',
      () =>
        downloads.download.mockRejectedValueOnce(
          new MediaLinkError(MediaLinkFailureCode.TOO_LARGE),
        ),
      PlatformMediaRefusal.TOO_LARGE,
      50,
    ],
    [
      'a download cut at the length limit',
      () =>
        downloads.download.mockRejectedValueOnce(new MediaLinkError(MediaLinkFailureCode.TOO_LONG)),
      PlatformMediaRefusal.TOO_LONG,
      300,
    ],
    [
      'the stored size of the day used up',
      () =>
        gate.countStoredBytes.mockRejectedValueOnce(
          new MediaLinkError(MediaLinkFailureCode.LIMIT_REACHED),
        ),
      PlatformMediaRefusal.STORAGE_LIMIT_REACHED,
      500,
    ],
    [
      'a file file-service finds too large',
      () => stored.mockResolvedValueOnce(Response.json({}, { status: 413 })),
      PlatformMediaRefusal.TOO_LARGE,
      50,
    ],
  ];

  it.each(NAMED_LIMITS)(
    'names the number for %s in every language',
    async (_n, arrange, code, limit) => {
      for (const language of PLATFORM_MEDIA_LOCALES) {
        tools.probes = [probed(30), probed(30, ['audio'])];
        arrange();
        const reply = await refusalOf({ language });
        expect(reply).toMatchObject({ code, limit });
        expect(reply.message).toContain(String(limit));
      }
    },
  );

  it('stores nothing when the caller leaves while the summary text is being read', async () => {
    const caller = new AbortController();
    descriptions.describe.mockImplementationOnce(async () => {
      caller.abort();
      return { items: [] };
    });
    expect(await ask({}, service(), caller.signal)).toMatchObject({
      ok: false,
      code: PlatformMediaRefusal.TIMEOUT,
    });
    expect(stored).not.toHaveBeenCalled();
  });

  it('removes the file when the caller leaves during the store', async () => {
    const caller = new AbortController();
    stored.mockImplementationOnce(async () => {
      caller.abort();
      return Response.json({ fileId: 'file-1' }, { status: 201 });
    });
    expect((await ask({}, service(), caller.signal)).ok).toBe(false);
    expect(files.remove).toHaveBeenCalledWith('user-1', 'file-1');
  });

  it('maps a scan refusal from the download path and never runs ffmpeg', async () => {
    assembler.assemble.mockRejectedValueOnce(new MediaLinkError(MediaLinkFailureCode.UNSAFE_FILE));
    expect((await refusalOf()).code).toBe(PlatformMediaRefusal.UNSAFE_FILE);
    expect(tools.calls).toHaveLength(0);
  });

  it('runs one job at a time and answers the second BUSY', async () => {
    const one = service();
    let release = (): void => undefined;
    probes.probe.mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => (release = resolve));
      return { facts, imageUrl, variant: [] };
    });
    const first = ask({}, one);
    await vi.waitFor(() => expect(probes.probe).toHaveBeenCalled());
    expect(await ask({}, one)).toMatchObject({ ok: false, code: PlatformMediaRefusal.BUSY });
    release();
    expect((await first).ok).toBe(true);
  });

  it('removes at start what a crash left of a download', async () => {
    await ask();
    const directory = downloads.download.mock.calls[0]?.[0].directory ?? '';
    expect(existsSync(directory)).toBe(false);
    // As a killed process would have left it.
    mkdirSync(directory);
    writeFileSync(join(directory, 'media.18.mp4'), 'x');

    await service().onModuleInit();
    expect(existsSync(directory)).toBe(false);
  });

  it('still hands the file back when the summary text cannot be read', async () => {
    descriptions.describe.mockRejectedValueOnce(new Error('down'));
    expect(await ask()).toMatchObject({ ok: true, summarySource: null });
  });
});

describe('platform media request and translations', () => {
  it.each([{ format: 'exe' }, { format: 'wav' }, { userId: '../x' }, { extra: 1 }])(
    'rejects %o',
    (extra) => {
      const body = {
        userId: 'u',
        url: YOUTUBE,
        format: PlatformMediaFormat.MP3,
        rightsConfirmed: true,
        ...extra,
      };
      expect(platformMediaDeliverSchema.safeParse(body).success).toBe(false);
    },
  );

  it('has every refusal in all 13 locales, falling back to English', () => {
    expect(PLATFORM_MEDIA_LOCALES).toHaveLength(13);
    for (const locale of PLATFORM_MEDIA_LOCALES) {
      for (const code of Object.values(PlatformMediaRefusal)) {
        const sentence = PLATFORM_MEDIA_TRANSLATIONS.get(locale)?.[code];
        expect(sentence).toBeTruthy();
        if (locale !== 'en') {
          expect(sentence).not.toBe(PLATFORM_MEDIA_TRANSLATIONS.get('en')?.[code]);
        }
      }
    }
    expect(platformMediaMessage(PlatformMediaRefusal.BUSY, 'xx-YY', null)).toContain('Another');
  });
});
