// The tool port and the download with the process wrapper faked: what is run, where the files
// land, and what each failure becomes. Real ffmpeg and yt-dlp run in the container proof.

import { existsSync } from 'node:fs';
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { HighlightErrorCode } from '@claw/shared-types';

import type * as ProcessModule from '../../../../common/utilities/process.utility';

const { run } = vi.hoisted(() => ({ run: vi.fn() }));
vi.mock('../../../../common/utilities/process.utility', async (original) => ({
  ...(await original<typeof ProcessModule>()),
  runBoundedProcess: run,
}));

import { BoundedProcessError } from '../../../../common/utilities/process.utility';
import { EgressRefusal } from '../../../sources/enums/egress-refusal.enum';
import { highlightLookLayout } from '../../selection/utilities/highlight-look-plan.utility';
import { HIGHLIGHT_SWEEP_SHEET_LAYOUT } from '../constants/highlight-ffmpeg.constants';
import { HighlightDownloadWatchdogManager } from '../managers/highlight-download-watchdog.manager';
import { HighlightDownloadManager } from '../managers/highlight-download.manager';
import { HighlightProbeRunnerManager } from '../managers/highlight-probe-runner.manager';
import { HighlightSheetManager } from '../managers/highlight-sheet.manager';
import { HighlightFfmpegRunnerService } from '../services/highlight-ffmpeg-runner.service';
import { HighlightMediaToolService } from '../services/highlight-media-tool.service';
import { createMediaWorld } from './support/highlight-media-world';

const YOUTUBE = 'https://www.youtube.com/watch?v=jNQXAC9IVRw';

let world: Awaited<ReturnType<typeof createMediaWorld>>;
let tool: HighlightMediaToolService;
let job: string;
let source: string;
let refusedInside = 0;
let overflowed = false;
const closed = vi.fn();

const egress = {
  openRun: vi.fn(() =>
    Promise.resolve({
      url: 'http://127.0.0.1:9',
      stats: () => ({
        bytesDown: 1n,
        bytesUp: 1n,
        overflowed,
        refused: {
          [EgressRefusal.INTERNAL]: refusedInside,
          [EgressRefusal.MALFORMED]: 0,
          [EgressRefusal.PORT]: 0,
          [EgressRefusal.UNRESOLVED]: 0,
        },
      }),
      close: () => {
        closed();
        return Promise.resolve();
      },
    }),
  ),
};

const done = (stdout = '', exitCode = 0) => ({
  exitCode,
  stdout: Buffer.from(stdout),
  stderrTail: '',
});

const ffprobeJson = (seconds: number, audio = true) =>
  JSON.stringify({
    streams: [
      { codec_type: 'video', codec_name: 'h264', width: 1280, height: 720, avg_frame_rate: '25/1' },
      ...(audio ? [{ codec_type: 'audio', codec_name: 'aac' }] : []),
    ],
    format: { duration: String(seconds), format_name: 'matroska,webm' },
  });

/** yt-dlp writes `media.mkv` into `--paths` and prints its path. */
async function fakeDownload(args: string[], content = 'video-bytes') {
  const directory = args[args.indexOf('--paths') + 1]!;
  const file = join(directory, 'media.mkv');
  await writeFile(file, content);
  return done(`${file}\n`);
}

beforeEach(async () => {
  world = await createMediaWorld();
  run.mockReset();
  egress.openRun.mockClear();
  closed.mockClear();
  refusedInside = 0;
  overflowed = false;
  const downloads = new HighlightDownloadManager(
    world.files,
    egress as never,
    new HighlightDownloadWatchdogManager(world.files),
    world.policy as never,
  );
  tool = new HighlightMediaToolService(
    world.root,
    world.files,
    new HighlightFfmpegRunnerService(world.policy as never),
    downloads,
    new HighlightSheetManager(world.files),
  );
  job = await world.workspace.jobDirectory('job1');
  source = join(job, 'source.mkv');
  await writeFile(source, 'source');
});

afterEach(async () => {
  await world.remove();
});

const request = (overrides: Record<string, unknown> = {}) => ({
  watchUrl: YOUTUBE,
  targetDirectory: job,
  maxBytes: 1000n,
  maxHeight: 1080,
  timeoutMs: 999_999_999,
  generation: 4,
  ...overrides,
});

const signal = () => new AbortController().signal;

describe('download', () => {
  const failsWith = (...lines: string[]) =>
    run.mockImplementation((_binary, _args, options) => {
      for (const line of lines) options.onStderrLine(line);
      return Promise.resolve(done('', 1));
    });

  it('keeps only the finished file, as source.<ext>, behind a guard it closes', async () => {
    await mkdir(join(job, 'download.part-2'));
    run.mockImplementation((binary: string, args: string[]) =>
      binary === 'ffprobe' ? Promise.resolve(done(ffprobeJson(60))) : fakeDownload(args),
    );
    const file = await tool.download(request(), signal(), () => {});
    expect(file.path).toBe(source);
    expect(file.info).toMatchObject({ durationMs: 60_000, height: 720 });
    expect(await readdir(job)).toEqual(['source.mkv']);
    const [binary, args, options] = run.mock.calls[0]!;
    expect(binary).toBe('yt-dlp');
    expect(args.slice(0, 2)).toEqual(['--proxy', 'http://127.0.0.1:9']);
    expect(args[args.indexOf('--paths') + 1]).toBe(join(job, 'download.part-4'));
    // 60 minutes is the most a download may take, whatever the request says.
    expect(options.timeoutMs).toBeLessThanOrEqual(3_600_000);
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it('refuses a file over the size cap and leaves nothing behind', async () => {
    run.mockImplementation((_binary, args: string[]) => fakeDownload(args, 'x'.repeat(2000)));
    await expect(tool.download(request(), signal(), () => {})).rejects.toThrow(
      HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE,
    );
    expect(await readdir(job)).toEqual(['source.mkv']);
  });

  it('does not accept a path yt-dlp prints outside its folder', async () => {
    run.mockResolvedValue(done(`${source}\n`));
    await expect(tool.download(request(), signal(), () => {})).rejects.toThrow(
      HighlightErrorCode.HIGHLIGHT_SOURCE_FAILED,
    );
  });

  it('retries a YouTube server block with other clients, and nothing else', async () => {
    failsWith("ERROR: [youtube] x: Sign in to confirm you're not a bot");
    await expect(tool.download(request(), signal(), () => {})).rejects.toThrow(
      HighlightErrorCode.HIGHLIGHT_SOURCE_SERVER_BLOCKED,
    );
    expect(run).toHaveBeenCalledTimes(3);
    expect(run.mock.calls[1]![1]).toContain('youtube:player_client=android_vr');
    expect(closed).toHaveBeenCalledTimes(3);
    run.mockClear();
    failsWith('ERROR: HTTP Error 404: Not Found');
    await expect(tool.download(request(), signal(), () => {})).rejects.toThrow(
      HighlightErrorCode.HIGHLIGHT_SOURCE_NOT_FOUND,
    );
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('calls a run the guard refused an unsupported source', async () => {
    refusedInside = 1;
    failsWith('ERROR: Tunnel connection failed: 403 Forbidden');
    await expect(
      tool.download(request({ watchUrl: 'https://vimeo.com/1' }), signal(), () => {}),
    ).rejects.toThrow(HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED);
  });

  it('calls a passed wire cap too large', async () => {
    overflowed = true;
    failsWith('ERROR: connection reset');
    await expect(tool.download(request(), signal(), () => {})).rejects.toThrow(
      HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE,
    );
  });

  it('reports progress from the folder size and never lets it go back', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const progress: number[] = [];
    try {
      run.mockImplementation(async (binary: string, args: string[]) => {
        if (binary === 'ffprobe') return done(ffprobeJson(60));
        const directory = args[args.indexOf('--paths') + 1]!;
        await writeFile(join(directory, 'expected-bytes.txt'), '100\n');
        await writeFile(join(directory, 'media.f1.part'), 'x'.repeat(66));
        await vi.advanceTimersByTimeAsync(5000);
        await vi.waitFor(() => expect(progress).toHaveLength(1));
        await rm(join(directory, 'media.f1.part'));
        await vi.advanceTimersByTimeAsync(5000);
        await vi.waitFor(() => expect(progress).toHaveLength(2));
        return fakeDownload(args);
      });
      await tool.download(request(), signal(), (fraction) => progress.push(fraction));
    } finally {
      vi.useRealTimers();
    }
    // 66 bytes of file plus the 4 of the size note.
    expect(progress).toEqual([0.7, 0.7]);
  });

  it('keeps an abort an abort, cleans up, and maps a missing tool', async () => {
    const controller = new AbortController();
    run.mockImplementation((_binary, _args, options) => {
      controller.abort();
      expect(options.signal.aborted).toBe(true);
      return Promise.reject(new BoundedProcessError('PROCESS_ABORTED'));
    });
    await expect(tool.download(request(), controller.signal, () => {})).rejects.toThrow(
      'PROCESS_ABORTED',
    );
    expect(await readdir(job)).toEqual(['source.mkv']);
    run.mockRejectedValue(new BoundedProcessError('PROCESS_SPAWN_FAILED'));
    await expect(tool.download(request(), signal(), () => {})).rejects.toThrow(
      HighlightErrorCode.HIGHLIGHT_SOURCE_TOOL_UNAVAILABLE,
    );
  });

  it.each(['file:///etc/passwd', 'http://x.com/', 'https://x.com:6379/', '--exec=id'])(
    'never starts a tool for %j',
    async (watchUrl) => {
      await expect(tool.download(request({ watchUrl }), signal(), () => {})).rejects.toThrow(
        HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED,
      );
      expect(run).not.toHaveBeenCalled();
    },
  );

  it('refuses a folder outside the volume', async () => {
    await expect(
      tool.download(request({ targetDirectory: dirname(world.root) }), signal(), () => {}),
    ).rejects.toThrow(HighlightErrorCode.HIGHLIGHT_INVALID_STATE);
    expect(run).not.toHaveBeenCalled();
  });
});

describe('file tools', () => {
  it('writes audio under the partial name and renames it when complete', async () => {
    const output = join(job, 'audio.wav');
    run.mockImplementation(async (_binary, args: string[]) => {
      expect(args.at(-1)).toBe(`${output}.part-4`);
      await writeFile(args.at(-1)!, 'wav');
      return done();
    });
    await tool.extractAudio({ sourcePath: source, outputPath: output, generation: 4 }, signal());
    expect(await readdir(job)).toEqual(['audio.wav', 'source.mkv']);
  });

  it('leaves no half file when ffmpeg fails', async () => {
    run.mockImplementation(async (_binary, args: string[]) => {
      await writeFile(args.at(-1)!, 'half');
      return done('', 1);
    });
    await expect(
      tool.extractAudio(
        { sourcePath: source, outputPath: join(job, 'audio.wav'), generation: 4 },
        signal(),
      ),
    ).rejects.toThrow(HighlightErrorCode.HIGHLIGHT_SOURCE_UNREADABLE);
    expect(await readdir(job)).toEqual(['source.mkv']);
  });

  it.each([
    ['sourcePath', '/etc/passwd'],
    ['outputPath', '/etc/cron.d/x'],
  ])('refuses a %s outside the volume', async (field, value) => {
    await expect(
      tool.extractAudio(
        { sourcePath: source, outputPath: join(job, 'a.wav'), generation: 1, [field]: value },
        signal(),
      ),
    ).rejects.toThrow(HighlightErrorCode.HIGHLIGHT_INVALID_STATE);
    expect(run).not.toHaveBeenCalled();
  });

  it('returns only the frames that exist', async () => {
    run.mockImplementation(async (_binary, args: string[]) => {
      if (args[args.indexOf('-ss') + 1] === '1.000') await writeFile(args.at(-1)!, 'jpg');
      return done();
    });
    const frames = await tool.extractFrames(
      {
        sourcePath: source,
        outputDirectory: join(job, 'frames'),
        generation: 2,
        timestampsMs: [1000, 999_000],
        width: 320,
      },
      signal(),
    );
    expect(frames).toEqual([{ atMs: 1000, path: join(job, 'frames', 'frame-1000.jpg') }]);
  });

  const scanRequest = (directory: string) => ({
    sourcePath: source,
    startMs: 300_000,
    endMs: 340_000,
    generation: 4,
    sheets: { ...HIGHLIGHT_SWEEP_SHEET_LAYOUT, directory },
  });

  /** ffmpeg writes `count` sheets and reports frames up to `lastSecond`. */
  const fakeScan = (count: number, lastSecond: number) =>
    run.mockImplementation(async (binary: string, args: string[], options) => {
      if (binary === 'ffprobe') return done(ffprobeJson(600));
      options.onStderrLine(`[Parsed_metadata_1 @ 0x1] frame:0 pts:0 pts_time:${lastSecond}`);
      for (let index = 0; index < count; index += 1) {
        await writeFile(args.at(-1)!.replace('%05d', String(index).padStart(5, '0')), 'jpg');
      }
      return done();
    });

  it('decodes once and returns sheets placed in source time', async () => {
    const directory = join(job, 'sheets-1');
    await mkdir(directory);
    await writeFile(join(directory, 'sheet-00009.jpg'), 'stale');
    // Two frames a second, 16 a sheet: 8 s of source each, so 40 s are five sheets (they were three at 1 fps).
    fakeScan(5, 39.9);
    const result = await tool.scan(scanRequest(directory), signal());
    expect(result.signals).toHaveLength(40);
    expect(result.signals[0]?.second).toBe(300);
    expect(result.sheets.map((sheet) => [sheet.index, sheet.startMs, sheet.endMs])).toEqual([
      [0, 300_000, 308_000],
      [1, 308_000, 316_000],
      [2, 316_000, 324_000],
      [3, 324_000, 332_000],
      [4, 332_000, 340_000],
    ]);
    expect(await readdir(directory)).toEqual([
      'sheet-00000.jpg',
      'sheet-00001.jpg',
      'sheet-00002.jpg',
      'sheet-00003.jpg',
      'sheet-00004.jpg',
    ]);
    const graph = run.mock.calls.find(([binary]) => binary === 'ffmpeg')![1] as string[];
    expect(graph[graph.indexOf('-filter_complex') + 1]).toContain('fps=2,');
    expect(run.mock.calls.filter(([binary]) => binary === 'ffmpeg')).toHaveLength(1);
    expect(run.mock.calls[1]![2].stallTimeoutMs).toBe(180_000);
  });

  it('fails a decode that stops short, and removes the sheets of a failed one', async () => {
    const directory = join(job, 'sheets-1');
    fakeScan(1, 5);
    await expect(tool.scan(scanRequest(directory), signal())).rejects.toThrow(
      HighlightErrorCode.HIGHLIGHT_SOURCE_INCOMPLETE,
    );
    run.mockImplementation(async (binary: string, args: string[]) => {
      if (binary === 'ffprobe') return done(ffprobeJson(600));
      await writeFile(args.at(-1)!.replace('%05d', '00000'), 'jpg');
      throw new BoundedProcessError('PROCESS_STALLED');
    });
    await expect(tool.scan(scanRequest(directory), signal())).rejects.toThrow(
      HighlightErrorCode.HIGHLIGHT_SOURCE_STALLED,
    );
    expect(await readdir(directory)).toEqual([]);
  });

  it('cuts dense sheets of one window only', async () => {
    const directory = join(job, 'dense-1');
    run.mockImplementation(async (_binary, args: string[]) => {
      expect(args.slice(args.indexOf('-ss'), args.indexOf('-ss') + 4)).toEqual([
        '-ss',
        '10.000',
        '-t',
        '5.000',
      ]);
      await writeFile(args.at(-1)!.replace('%05d', '00000'), 'jpg');
      return done();
    });
    const sheets = await tool.extractSheets(
      {
        sourcePath: source,
        outputDirectory: directory,
        generation: 1,
        startMs: 10_000,
        endMs: 15_000,
        fps: 3,
        columns: 4,
        rows: 4,
        cellWidth: 320,
        cellHeight: 180,
      },
      signal(),
    );
    expect(sheets).toHaveLength(1);
    expect(existsSync(sheets[0]!.path)).toBe(true);
  });

  // The close look (ADR-237 amendment 2026-12-13): one candidate's own sheet, 8 frames from its start to its
  // end, made by this same guarded wrapper from the source, under a folder of the job.
  it('cuts a candidate close look: 8 frames over exactly its seconds, in one sheet', async () => {
    const directory = join(job, 'look-c07');
    let args: string[] = [];
    run.mockImplementation(async (_binary, ffmpegArgs: string[]) => {
      args = ffmpegArgs;
      await writeFile(ffmpegArgs.at(-1)!.replace('%05d', '00000'), 'jpg');
      return done();
    });
    const sheets = await tool.extractSheets(
      {
        ...highlightLookLayout({ startMs: 125_000, endMs: 155_000 }, { width: 320, height: 180 }),
        sourcePath: source,
        outputDirectory: directory,
        generation: 6,
        startMs: 125_000,
        endMs: 155_000,
      },
      signal(),
    );
    expect(sheets).toEqual([
      { index: 0, startMs: 125_000, endMs: 155_000, path: join(directory, 'sheet-00000.jpg') },
    ]);
    expect(args.slice(args.indexOf('-ss'), args.indexOf('-ss') + 4)).toEqual([
      '-ss',
      '125.000',
      '-t',
      '30.000',
    ]);
    expect(args.slice(args.indexOf('-i') - 4, args.indexOf('-i') + 1)).toEqual([
      '-protocol_whitelist',
      'file',
      '-format_whitelist',
      'mov,matroska,webm,mpegts,flv,wav',
      '-i',
    ]);
    const graph = args[args.indexOf('-filter_complex') + 1]!;
    expect(graph).toContain('tile=4x2');
    expect(graph).toMatch(/fps=0\.2666/u);
    // The partial name carries the lease generation, then the sheet is renamed.
    expect(args.at(-1)).toContain('.part-6');
    expect(await readdir(directory)).toEqual(['sheet-00000.jpg']);
  });
});

describe('probe runner', () => {
  const runner = () => new HighlightProbeRunnerManager(egress as never);
  const facts = JSON.stringify({ duration: 19, live_status: 'not_live', vcodec: 'avc1' });

  it('reads the facts through its own guard and closes it', async () => {
    run.mockResolvedValue(done(`${facts}\n`));
    await expect(runner().read(YOUTUBE, 60)).resolves.toMatchObject({ durationMs: 19_000 });
    const [, args, options] = run.mock.calls[0]!;
    expect(args).toContain('--skip-download');
    expect(args.slice(0, 2)).toEqual(['--proxy', 'http://127.0.0.1:9']);
    expect(options.timeoutMs).toBeLessThanOrEqual(45_000);
    expect(options.maxOutputBytes).toBe(65_536);
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it('throws the refusal of the facts, a classified failure and a timeout', async () => {
    run.mockResolvedValue(done(`${facts}\n`));
    await expect(runner().read(YOUTUBE, 10)).rejects.toThrow(
      HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LONG,
    );
    run.mockImplementation((_binary, _args, options) => {
      options.onStderrLine('ERROR: HTTP Error 429: Too Many Requests');
      return Promise.resolve(done('', 1));
    });
    await expect(runner().read('https://vimeo.com/1', 60)).rejects.toThrow(
      HighlightErrorCode.HIGHLIGHT_SOURCE_RATE_LIMITED,
    );
    // A timeout is asked again after jittered waits (see highlight-probe-resilience.spec.ts).
    vi.useFakeTimers();
    try {
      run.mockRejectedValue(new BoundedProcessError('PROCESS_TIMEOUT'));
      const outcome = expect(runner().read(YOUTUBE, 60)).rejects.toThrow(
        HighlightErrorCode.HIGHLIGHT_SOURCE_TIMEOUT,
      );
      await vi.advanceTimersByTimeAsync(60_000);
      await outcome;
    } finally {
      vi.useRealTimers();
    }
  });

  it('calls a refused inside destination unsupported', async () => {
    refusedInside = 2;
    run.mockResolvedValue(done('', 1));
    await expect(runner().read('https://vimeo.com/1', 60)).rejects.toThrow(
      HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED,
    );
  });
});
