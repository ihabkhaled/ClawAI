import { readdirSync, writeFileSync } from 'node:fs';

import {
  FileEngineId,
  FileErrorCode,
  FileFormat,
  type FileJob,
  type FileJobResult,
  type FileOp,
  FileOpType,
} from '@claw/shared-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MEDIA_DECODERS } from '../../../core/constants/media.constants';
import { ToolStatus } from '../../../core/enums/tool-status.enum';
import type { ToolResult } from '../../../core/types/process.types';
import { testJob } from '../../../core/testing/job.fixture';
import { videoEngine } from '../index';
import { createVideoEngine } from '../video.engine';

type FakeMedia = {
  format?: string;
  duration?: string;
  width?: number;
  height?: number;
  videoCodec?: string | null;
  audioCodec?: string | null;
  subtitleCodecs?: string[];
  tag?: string;
  rotation?: number;
  pixelRatio?: string;
  transfer?: string;
  /** What ffprobe lists as packets: stream, start and length. Whole and steady when left out. */
  packets?: string;
};

type FakeTools = {
  /** What ffprobe says about an input, by file name. */
  inputs: Map<string, FakeMedia | null>;
  /** What ffprobe says about anything the engine wrote. */
  output: FakeMedia;
  ffmpeg: string[][];
  /** Every ffprobe call. */
  probes: string[][];
  /** What a failed ffprobe prints. */
  probeStderr: string;
  outputBytes: number;
  ffmpegStatus: ToolStatus;
  /** What ffmpeg prints. */
  stdout: string;
  stderr: string;
  /** Which tracks of the source can be opened, one entry each (false: decoder not on the list). */
  tracks: { video: boolean[]; audio: boolean[] };
};

function fakeTools(): FakeTools {
  return {
    inputs: new Map(),
    output: {},
    ffmpeg: [],
    probes: [],
    probeStderr: '',
    outputBytes: 10,
    ffmpegStatus: ToolStatus.OK,
    stdout: '',
    stderr: '',
    tracks: { video: [true], audio: [true] },
  };
}

function probeJson(media: FakeMedia): string {
  const streams = [
    ...(media.videoCodec === null
      ? []
      : [
          {
            index: 0,
            codec_type: 'video',
            codec_name: media.videoCodec ?? 'h264',
            codec_tag_string: media.tag ?? 'avc1',
            width: media.width ?? 640,
            height: media.height ?? 360,
            sample_aspect_ratio: media.pixelRatio ?? '1:1',
            color_transfer: media.transfer ?? 'bt709',
            side_data_list: [{ rotation: media.rotation ?? 0 }],
          },
        ]),
    ...(media.audioCodec === null
      ? []
      : [{ codec_type: 'audio', codec_name: media.audioCodec ?? 'aac' }]),
    ...(media.subtitleCodecs ?? []).map((codec) => ({ codec_type: 'subtitle', codec_name: codec })),
  ];
  const format = {
    format_name: media.format ?? 'mov,mp4,m4a,3gp,3g2,mj2',
    duration: media.duration ?? '5.0',
  };
  return JSON.stringify({ streams, format });
}

function packetsOf(media: FakeMedia): string {
  const seconds = Number(media.duration ?? '5.0');
  const whole = Array.from({ length: seconds }, (_, at) => `0,${String(at)}.000000,1.000000`);
  return media.packets ?? whole.join('\n');
}

/** Stands in for `runTool`: answers ffprobe and writes the file ffmpeg was asked for. */
function runFake(tools: FakeTools, tool: string, args: readonly string[]): Promise<ToolResult> {
  const answer = (status: ToolStatus, text = '', stderr = ''): Promise<ToolResult> =>
    Promise.resolve({ status, exitCode: 0, stdout: Buffer.from(text), stderr });
  const files = args.filter((arg) => arg.startsWith('file:')).map((arg) => arg.slice(5));
  if (tool === 'ffprobe') {
    tools.probes.push([...args]);
    const name = (files.at(-1) ?? '').split(/[\\/]/u).at(-1) ?? '';
    const media = tools.inputs.has(name) ? tools.inputs.get(name) : tools.output;
    const read = args.includes('-show_entries') ? packetsOf : probeJson;
    return media
      ? answer(ToolStatus.OK, read(media))
      : answer(ToolStatus.FAILED, '', tools.probeStderr);
  }
  tools.ffmpeg.push([...args]);
  const frames = args.find((arg) => /^-frames:[va]$/u.test(arg));
  if (frames !== undefined && args.at(-1) === '-') {
    const kind = frames.endsWith('v') ? 'video' : 'audio';
    const track = Number(/^0:[va]:(\d+)$/u.exec(args[args.indexOf('-map') + 1] ?? '')?.[1]);
    const readable = tools.tracks[kind].at(track);
    if (readable === undefined) {
      return answer(ToolStatus.FAILED, '', "Stream map '0:x:9' matches no streams.");
    }
    return readable
      ? answer(ToolStatus.OK)
      : answer(ToolStatus.FAILED, '', "[dca @ 0x1] Codec (dca) not on whitelist 'h264'");
  }
  if (args.at(-1) !== '-' && tools.ffmpegStatus === ToolStatus.OK) {
    writeFileSync((args.at(-1) ?? '').slice(5), Buffer.alloc(tools.outputBytes, 1));
  }
  return answer(tools.ffmpegStatus, tools.stdout, tools.stderr);
}

const state = vi.hoisted(() => ({ tools: undefined as unknown }));

vi.mock('../../../core/process/run-tool.utility', () => ({
  runTool: (tool: string, args: readonly string[]) => runFake(state.tools as FakeTools, tool, args),
}));

const disposers: (() => Promise<void>)[] = [];
let tools: FakeTools;

beforeEach(() => {
  tools = fakeTools();
  state.tools = tools;
});

afterEach(async () => {
  await Promise.all(disposers.splice(0).map((dispose) => dispose()));
});

async function job(
  formats: FileFormat[],
  outputFormat: FileFormat,
  ops: FileOp[] = [],
  content = 'bytes',
): Promise<FileJob> {
  const made = await testJob({
    engine: FileEngineId.VIDEO,
    inputs: formats.map((format) => ({ format, content })),
    outputFormat,
    ops,
  });
  disposers.push(made.dispose);
  return made.job;
}

function errorOf(result: FileJobResult): string {
  return result.ok ? 'ok' : result.errorCode;
}

const encodes = (): string[][] => tools.ffmpeg.filter((args) => args.at(-1) !== '-');

describe('video engine decoders', () => {
  const unlisted = "[ffv1 @ 0x1] Codec (ffv1) not on whitelist 'h264,aac'";

  it('lets every input of ffmpeg and ffprobe open only the allowed decoders', async () => {
    const ops: FileOp[][] = [[], [{ type: FileOpType.FRAMES, everySec: 1 }]];
    for (const [at, op] of ops.entries()) {
      const format = at === 0 ? FileFormat.WEBM : FileFormat.PNG;
      await videoEngine.run(await job([FileFormat.MP4, FileFormat.MP4], format, op));
    }
    const calls = [...tools.probes, ...tools.ffmpeg];
    expect(calls.length).toBeGreaterThan(6);
    for (const args of calls) {
      for (const [at, arg] of args.entries()) {
        if (arg === '-i') {
          const before = args.slice(0, at);
          expect(before[before.lastIndexOf('-codec_whitelist') + 1]).toBe(MEDIA_DECODERS);
        }
      }
    }
  });

  it('refuses a stream with an unusual codec in a normal container as an unsupported source', async () => {
    tools.inputs.set('in-0.mp4', null);
    tools.probeStderr = unlisted;
    tools.tracks = { video: [false], audio: [true] };
    const result = await videoEngine.run(await job([FileFormat.MP4], FileFormat.WEBM));
    expect(result).toMatchObject({
      errorCode: FileErrorCode.UNSUPPORTED_SOURCE,
      errorParams: { check: 'codec' },
    });
    expect(encodes()).toHaveLength(0);
  });

  it('refuses the same when ffmpeg meets it after the probe was fine', async () => {
    tools.ffmpegStatus = ToolStatus.FAILED;
    tools.stderr = unlisted;
    const result = await videoEngine.run(await job([FileFormat.MP4], FileFormat.WEBM));
    expect(result).toMatchObject({
      errorCode: FileErrorCode.UNSUPPORTED_SOURCE,
      errorParams: { check: 'codec' },
    });
  });
});

describe('video engine tracks it will not open', () => {
  const unlisted = "[dca @ 0x1] Codec (dca) not on whitelist 'h264,aac'";
  const matroska = { format: 'matroska,webm' };

  beforeEach(() => {
    tools.inputs.set('in-0.mkv', null);
    tools.probeStderr = unlisted;
  });

  it('converts a file whose extra sound track cannot be read, and says it was left out', async () => {
    tools.tracks = { video: [true], audio: [true, false] };
    tools.inputs.set('readable-0.mkv', matroska);
    const result = await videoEngine.run(await job([FileFormat.MKV], FileFormat.MP4));
    expect(result).toMatchObject({ ok: true, info: { notes: ['trackLeftOut'] } });
    const copy = tools.ffmpeg.find((args) => args.includes('matroska'));
    expect(copy).toEqual(expect.arrayContaining(['0:v:0', '0:a:0', 'copy']));
    expect(copy).not.toContain('0:a:1');
    expect(encodes().some((args) => args.some((arg) => arg.endsWith('readable-0.mkv')))).toBe(true);
  });

  it('keeps the picture and says so when the only sound cannot be read', async () => {
    tools.tracks = { video: [true], audio: [false] };
    tools.inputs.set('readable-0.mkv', { ...matroska, audioCodec: null });
    const result = await videoEngine.run(await job([FileFormat.MKV], FileFormat.MP4));
    expect(result).toMatchObject({ ok: true, info: { notes: ['soundUnreadable'] } });
  });

  it('converts a file whose only odd part is a subtitle track, and says it was left out', async () => {
    tools.tracks = { video: [true], audio: [true] };
    tools.inputs.set('readable-0.mkv', matroska);
    const result = await videoEngine.run(await job([FileFormat.MKV], FileFormat.MP4));
    expect(result).toMatchObject({ ok: true, info: { notes: ['trackLeftOut'] } });
    expect(tools.ffmpeg.find((args) => args.includes('matroska'))).toContain('-sn');
  });

  it('refuses a file whose picture cannot be read: nothing asked for can be made', async () => {
    tools.tracks = { video: [false], audio: [true] };
    const result = await videoEngine.run(await job([FileFormat.MKV], FileFormat.MP4));
    expect(result).toMatchObject({
      ok: false,
      errorCode: FileErrorCode.UNSUPPORTED_SOURCE,
      errorParams: { check: 'codec' },
    });
  });

  it('refuses sound taken from a file whose only sound cannot be read, not as "no sound"', async () => {
    tools.tracks = { video: [true], audio: [false] };
    tools.inputs.set('readable-0.mkv', { ...matroska, audioCodec: null });
    const result = await videoEngine.run(await job([FileFormat.MKV], FileFormat.MP3));
    expect(result).toMatchObject({
      ok: false,
      errorCode: FileErrorCode.UNSUPPORTED_SOURCE,
      errorParams: { check: 'codec' },
    });
  });

  it('adds no note to a file that was read as it was', async () => {
    tools.inputs.set('in-0.mkv', { format: 'matroska,webm' });
    tools.probeStderr = '';
    const result = await videoEngine.run(await job([FileFormat.MKV], FileFormat.MP4));
    expect(result).toMatchObject({ ok: true });
    expect(result).not.toHaveProperty('info');
  });
});

describe('video engine limits on the real stream and on the shared disk', () => {
  it('caps the size of every picture ffmpeg decodes, before each input', async () => {
    await videoEngine.run(await job([FileFormat.MP4], FileFormat.WEBM));
    for (const args of tools.ffmpeg) {
      const inputs = args.flatMap((arg, at) => (arg === '-i' ? [args.slice(at - 2, at)] : []));
      expect(inputs.length).toBeGreaterThan(0);
      expect(inputs.every(([flag]) => flag === '-max_pixels')).toBe(true);
    }
  });

  it('refuses a stream whose pictures grow past the size its header gave', async () => {
    tools.stderr =
      '[mjpeg @ 0x1] Picture size 12000x12000 exceeds specified max pixel count 44000000, see';
    const result = await videoEngine.run(await job([FileFormat.MP4], FileFormat.WEBM));
    expect(result).toMatchObject({
      errorCode: FileErrorCode.LIMIT_EXCEEDED,
      errorParams: { limit: 'pixels', got: 144_000_000 },
    });
  });

  it('stops a batch as soon as its files together pass the limit', async () => {
    const made = await job(Array(6).fill(FileFormat.MP4) as FileFormat[], FileFormat.GIF);
    const limits = { ...made.limits, maxOutputBytes: 25_000 };
    for (const index of [0, 1, 2, 3, 4, 5]) {
      tools.inputs.set(`in-${String(index)}.mp4`, {});
    }
    tools.output = { format: 'gif' };
    tools.outputBytes = 10_000;
    const result = await videoEngine.run({ ...made, limits });
    expect(result).toMatchObject({
      errorCode: FileErrorCode.LIMIT_EXCEEDED,
      errorParams: { limit: 'outputBytes' },
    });
    expect(encodes()).toHaveLength(3);
  });

  it('stops a batch of stills as soon as there are too many', async () => {
    const op: FileOp = { type: FileOpType.FRAMES, everySec: 1 };
    const made = await job(Array(6).fill(FileFormat.MP4) as FileFormat[], FileFormat.PNG, [op]);
    const limits = { ...made.limits, maxOutputFiles: 7 };
    tools.output = { format: 'png_pipe' };
    for (const index of [0, 1, 2, 3, 4, 5]) {
      tools.inputs.set(`in-${String(index)}.mp4`, {});
    }
    const result = await videoEngine.run({ ...made, limits });
    expect(result).toMatchObject({ errorParams: { limit: 'outputFiles', max: 7 } });
    expect(encodes()).toHaveLength(10);
  });

  it('stops the stills of one video as soon as they pass the limit together', async () => {
    const op: FileOp = { type: FileOpType.FRAMES, everySec: 1 };
    const made = await job([FileFormat.MP4], FileFormat.PNG, [op]);
    tools.inputs.set('in-0.mp4', {});
    tools.output = { format: 'png_pipe' };
    tools.outputBytes = 10_000;
    const limits = { ...made.limits, maxOutputBytes: 25_000 };
    const result = await videoEngine.run({ ...made, limits });
    expect(result).toMatchObject({ errorParams: { limit: 'outputBytes' } });
    expect(encodes()).toHaveLength(3);
  });

  it('takes away what a missed input of a batch left on the disk', async () => {
    tools.inputs.set('in-0.mp4', {});
    tools.inputs.set('in-1.mp4', {});
    const made = await job([FileFormat.MP4, FileFormat.MP4], FileFormat.GIF);
    tools.output = { format: 'gif', duration: '1.0' };
    const result = await videoEngine.run(made);
    expect(result.ok).toBe(false);
    expect(readdirSync(made.scratchDir).filter((name) => name.endsWith('.gif'))).toEqual([]);
  });
});

describe('video engine', () => {
  it('supports video in, and pictures or subtitles only into a video', () => {
    expect(videoEngine.supports(FileFormat.MP4, null, FileFormat.WEBM)).toBe(true);
    expect(videoEngine.supports(FileFormat.MOV, null, FileFormat.MP3)).toBe(true);
    expect(videoEngine.supports(FileFormat.PNG, null, FileFormat.MP4)).toBe(true);
    expect(videoEngine.supports(FileFormat.PNG, null, FileFormat.JPG)).toBe(false);
    expect(videoEngine.supports(FileFormat.SRT, null, FileFormat.VTT)).toBe(false);
    expect(videoEngine.supports(FileFormat.PDF, null, FileFormat.MP4)).toBe(false);
    const op: FileOp = { type: FileOpType.PAGES, ranges: [] };
    expect(videoEngine.supports(FileFormat.MP4, op, FileFormat.MP4)).toBe(false);
  });

  it('copies streams when the container takes them, and strips metadata', async () => {
    const result = await videoEngine.run(await job([FileFormat.MP4], FileFormat.MOV));
    expect(result.ok).toBe(true);
    const args = encodes()[0] ?? [];
    expect(args.join(' ')).toContain('-c:v copy -c:a copy -map_metadata -1');
    expect(args).toContain('-protocol_whitelist');
  });

  it('keeps metadata only when asked', async () => {
    const op: FileOp = { type: FileOpType.METADATA, keep: true };
    await videoEngine.run(await job([FileFormat.MP4], FileFormat.MP4, [op]));
    expect(encodes()[0]?.join(' ')).toContain('-map_metadata 0');
  });

  it.each([
    [{ duration: '61' }, 'durationSec'],
    [{ width: 9000, height: 9000 }, 'pixels'],
  ])('refuses an input over a limit with the number (%o)', async (media, limit) => {
    tools.inputs.set('in-0.mp4', media);
    const result = await videoEngine.run(await job([FileFormat.MP4], FileFormat.WEBM));
    expect(result).toMatchObject({
      ok: false,
      errorCode: FileErrorCode.LIMIT_EXCEEDED,
      errorParams: { limit },
    });
    expect(tools.ffmpeg).toHaveLength(0);
  });

  it.each([
    ['not media at all', null],
    ['a playlist renamed to mp4', { format: 'hls' }],
    ['audio only', { videoCodec: null }],
  ])('refuses %s without running ffmpeg', async (_name, media) => {
    tools.inputs.set('in-0.mp4', media);
    const result = await videoEngine.run(await job([FileFormat.MP4], FileFormat.WEBM));
    expect(errorOf(result)).toBe(FileErrorCode.SOURCE_CORRUPT);
    expect(tools.ffmpeg).toHaveLength(0);
  });

  it('refuses a protected stream', async () => {
    tools.inputs.set('in-0.mp4', { tag: 'encv' });
    const result = await videoEngine.run(await job([FileFormat.MP4], FileFormat.WEBM));
    expect(errorOf(result)).toBe(FileErrorCode.PROTECTED_CONTENT);
  });

  it('refuses more bytes than the job may read', async () => {
    const made = await job([FileFormat.MP4], FileFormat.WEBM);
    const result = await videoEngine.run({
      ...made,
      limits: { ...made.limits, maxInputBytes: 1 },
    });
    expect(errorOf(result)).toBe(FileErrorCode.LIMIT_EXCEEDED);
  });

  it.each<FileOp>([
    { type: FileOpType.SPEED, factor: Number.NaN },
    { type: FileOpType.SPEED, factor: 100 },
    { type: FileOpType.TRIM, startSec: -1 },
    { type: FileOpType.RESIZE, width: '1; rm -rf /' as unknown as number },
    { type: FileOpType.CROP, x: 0.5, y: 0, width: 10, height: 10 },
    { type: FileOpType.VOLUME, gainDb: Number.POSITIVE_INFINITY },
    { type: FileOpType.ROTATE, degrees: 45 as 90 },
  ])('refuses a hostile op value before any tool runs (%o)', async (op) => {
    const result = await videoEngine.run(await job([FileFormat.MP4], FileFormat.MP4, [op]));
    expect(errorOf(result)).toBe(FileErrorCode.CONVERSION_FAILED);
    expect(tools.ffmpeg).toHaveLength(0);
  });

  it('says there is no sound instead of writing a silent file', async () => {
    tools.inputs.set('in-0.mp4', { audioCodec: null });
    const result = await videoEngine.run(await job([FileFormat.MP4], FileFormat.MP3));
    expect(errorOf(result)).toBe(FileErrorCode.NO_AUDIO_TRACK);
  });

  it('refuses picture subtitles and a missing track', async () => {
    const made = await job([FileFormat.MKV], FileFormat.SRT);
    tools.inputs.set('in-0.mkv', { format: 'matroska,webm' });
    expect(errorOf(await videoEngine.run(made))).toBe(FileErrorCode.NO_SUBTITLE_TRACK);
    tools.inputs.set('in-0.mkv', {
      format: 'matroska,webm',
      subtitleCodecs: ['hdmv_pgs_subtitle'],
    });
    expect(errorOf(await videoEngine.run(made))).toBe(FileErrorCode.UNSUPPORTED_SOURCE);
  });

  it('refuses a switched-off operation', async () => {
    const engine = createVideoEngine({ gifEnabled: false });
    const result = await engine.run(await job([FileFormat.MP4], FileFormat.GIF));
    expect(errorOf(result)).toBe(FileErrorCode.ENGINE_UNAVAILABLE);
    expect(tools.ffmpeg).toHaveLength(0);
  });

  it('refuses a GIF, a frame set and a split that are too big, with the number', async () => {
    tools.inputs.set('in-0.mp4', { duration: '50' });
    const cases: [FileFormat, FileOp[], string][] = [
      [FileFormat.GIF, [], 'gifDurationSec'],
      [FileFormat.JPG, [{ type: FileOpType.FRAMES, everySec: 0.5 }], 'frames'],
      [FileFormat.MP4, [{ type: FileOpType.SPLIT, every: 1 }], 'splitParts'],
      [FileFormat.MP4, [{ type: FileOpType.SPEED, factor: 0.25 }], 'durationSec'],
    ];
    for (const [format, ops, limit] of cases) {
      tools.output = { duration: '200' };
      const result = await videoEngine.run(await job([FileFormat.MP4], format, ops));
      expect(result).toMatchObject({ ok: false, errorParams: { limit } });
    }
  });

  it('never delivers a file above the asked size', async () => {
    tools.outputBytes = 500_000;
    const op: FileOp = { type: FileOpType.COMPRESS, targetBytes: 100_000 };
    const made = await job([FileFormat.MP4], FileFormat.MP4, [op], 'x'.repeat(1_000_000));
    expect(errorOf(await videoEngine.run(made))).toBe(FileErrorCode.TARGET_SIZE_UNREACHABLE);
  });

  it('does not call an unchanged size smaller', async () => {
    const op: FileOp = { type: FileOpType.COMPRESS };
    const made = await job([FileFormat.MP4], FileFormat.MP4, [op]);
    expect(errorOf(await videoEngine.run(made))).toBe(FileErrorCode.TARGET_SIZE_UNREACHABLE);
  });

  it('fails a truncated result instead of delivering it', async () => {
    tools.inputs.set('in-0.mp4', {});
    tools.output = { duration: '1.0' };
    const result = await videoEngine.run(await job([FileFormat.MP4], FileFormat.MOV));
    expect(errorOf(result)).toBe(FileErrorCode.VERIFY_FAILED);
  });

  it.each([
    [ToolStatus.TIMED_OUT, FileErrorCode.TIMEOUT],
    [ToolStatus.SPAWN_FAILED, FileErrorCode.ENGINE_UNAVAILABLE],
    [ToolStatus.FAILED, FileErrorCode.CONVERSION_FAILED],
  ])('turns a tool ending %s into %s', async (status, code) => {
    tools.ffmpegStatus = status;
    const result = await videoEngine.run(await job([FileFormat.MP4], FileFormat.MOV));
    expect(errorOf(result)).toBe(code);
  });

  it('delivers the good inputs of a batch and lists the bad one', async () => {
    tools.inputs.set('in-1.mp4', null);
    const made = await job([FileFormat.MP4, FileFormat.MP4], FileFormat.MOV);
    const result = await videoEngine.run(made);
    expect(result).toMatchObject({
      ok: true,
      missed: [{ inputIndex: 1, errorCode: FileErrorCode.SOURCE_CORRUPT }],
    });
  });

  it('joins clips in the asked order and fills silence for a mute one', async () => {
    tools.inputs.set('in-0.mp4', { audioCodec: null });
    tools.inputs.set('in-1.mp4', {});
    tools.output = { duration: '10' };
    const op: FileOp = { type: FileOpType.MERGE, order: [2, 1] };
    const result = await videoEngine.run(
      await job([FileFormat.MP4, FileFormat.MP4], FileFormat.MP4, [op]),
    );
    expect(result.ok).toBe(true);
    const args = encodes()[0] ?? [];
    const first = args.find((arg) => arg.startsWith('file:'));
    expect(first).toContain('in-1.mp4');
    expect(args.join(' ')).toContain('anullsrc');
  });

  it('refuses a merge order that skips a clip', async () => {
    const op: FileOp = { type: FileOpType.MERGE, order: [1, 1] };
    const made = await job([FileFormat.MP4, FileFormat.MP4], FileFormat.MP4, [op]);
    expect(errorOf(await videoEngine.run(made))).toBe(FileErrorCode.CONVERSION_FAILED);
  });

  it('rewrites attached subtitles before ffmpeg sees them', async () => {
    const srt = '1\n00:00:01,000 --> 00:00:02,000\n<font face="x">{\\fn evil}مرحبا</font>\n';
    const made = await testJob({
      engine: FileEngineId.VIDEO,
      inputs: [
        { format: FileFormat.MP4, content: 'video' },
        { format: FileFormat.SRT, content: srt },
      ],
      outputFormat: FileFormat.MP4,
    });
    disposers.push(made.dispose);
    const result = await videoEngine.run(made.job);
    expect(result.ok).toBe(true);
    expect(encodes()[0]?.join(' ')).toContain('attached-subtitles.vtt');
    expect(encodes()[0]?.join(' ')).toContain('mov_text');
  });

  it('calls a cut-off source damaged before anything is written', async () => {
    const packets = '0,0.000000,1.000000\n0,1.000000,1.000000';
    tools.inputs.set('in-0.mp4', { duration: '20', packets });
    const result = await videoEngine.run(await job([FileFormat.MP4], FileFormat.MP4));
    expect(errorOf(result)).toBe(FileErrorCode.SOURCE_CORRUPT);
    expect(tools.ffmpeg).toHaveLength(0);
  });

  it('takes the last picture that started when the sound goes on without one', async () => {
    const packets = '0,0.000000,1.000000\n0,1.000000,1.000000\n1,5.000000,1.000000';
    tools.inputs.set('in-0.mp4', { duration: '6', packets });
    const op: FileOp = { type: FileOpType.FRAMES, atSec: 4 };
    tools.output = { format: 'png_pipe' };
    const result = await videoEngine.run(await job([FileFormat.MP4], FileFormat.PNG, [op]));
    expect(result.ok).toBe(true);
    expect(encodes()[0]?.join(' ')).toContain('-ss 0.998 ');
  });

  it('expects a GIF as long as the pictures, not as long as the sound', async () => {
    tools.inputs.set('in-0.mp4', { duration: '6', packets: '0,0.000000,3.000000\n1,5.0,1.0' });
    tools.output = { format: 'gif', duration: '3' };
    const result = await videoEngine.run(await job([FileFormat.MP4], FileFormat.GIF));
    expect(result.ok).toBe(true);
  });

  it('squares wide pixels and brings HDR colours back', async () => {
    tools.inputs.set('in-0.mov', { pixelRatio: '32:27', width: 720, transfer: 'arib-std-b67' });
    await videoEngine.run(await job([FileFormat.MOV], FileFormat.WEBM));
    const args = encodes()[0]?.join(' ') ?? '';
    expect(args).toContain('scale=853:360,setsar=1');
    expect(args).toContain('tonemap=');
  });

  it('turns the picture itself when the container cannot tell a player to', async () => {
    tools.inputs.set('in-0.mov', { rotation: -90 });
    await videoEngine.run(await job([FileFormat.MOV], FileFormat.MP4));
    expect(encodes()[0]?.join(' ')).toContain('-c:v copy');
    await videoEngine.run(await job([FileFormat.MOV], FileFormat.MKV));
    expect(encodes()[1]?.join(' ')).toContain('-c:v libx264');
  });

  it('leaves a file alone that is already under the asked size', async () => {
    const op: FileOp = { type: FileOpType.COMPRESS, targetBytes: 1_000_000 };
    const result = await videoEngine.run(await job([FileFormat.MP4], FileFormat.MP4, [op]));
    expect(result).toEqual(expect.objectContaining({ ok: true }));
    expect(result).not.toHaveProperty('lossNotes');
    expect(encodes()[0]?.join(' ')).toContain('-c:v copy');
  });

  it('aims lower when quality alone did not make it smaller', async () => {
    tools.outputBytes = 1_000_000;
    const op: FileOp = { type: FileOpType.COMPRESS };
    const made = await job([FileFormat.MP4], FileFormat.MP4, [op], 'x'.repeat(1_000_000));
    await videoEngine.run(made);
    expect(encodes()[1]?.join(' ')).toContain('-maxrate');
  });

  it('refuses one side over the cap instead of shrinking it quietly', async () => {
    const op: FileOp = { type: FileOpType.RESIZE, height: 1080 };
    const result = await videoEngine.run(await job([FileFormat.MP4], FileFormat.MP4, [op]));
    expect(result).toMatchObject({ errorParams: { limit: 'videoHeight', got: 1080, max: 720 } });
  });

  it('names the phone tags to keep, and brings six channels to a layout Opus takes', async () => {
    const op: FileOp = { type: FileOpType.METADATA, keep: true };
    await videoEngine.run(await job([FileFormat.MP4], FileFormat.MOV, [op]));
    expect(encodes()[0]).toContain('+faststart+use_metadata_tags');
    await videoEngine.run(await job([FileFormat.MP4], FileFormat.WEBM));
    expect(encodes()[1]?.join(' ')).toContain('aformat=channel_layouts=7.1|5.1|stereo|mono');
  });

  it('puts white behind the clear parts of a GIF and says so', async () => {
    tools.inputs.set('in-0.gif', { format: 'gif', audioCodec: null });
    tools.stdout = 'lavfi.signalstats.YMIN=0\n';
    const result = await videoEngine.run(await job([FileFormat.GIF], FileFormat.MP4));
    expect(result).toMatchObject({ ok: true, lossNotes: ['quality', 'transparency'] });
    expect(encodes()[0]?.join(' ')).toContain('[under];[under]format=rgba,lutrgb=r=255');
  });

  it('drops the subtitle lines after the end, and refuses when none is left', async () => {
    const run = async (from: string): Promise<FileJobResult> => {
      const content = `1\n00:00:${from},000 --> 00:00:50,000\nHi\n`;
      const made = await testJob({
        engine: FileEngineId.VIDEO,
        inputs: [
          { format: FileFormat.MP4, content: 'video' },
          { format: FileFormat.SRT, content },
        ],
        outputFormat: FileFormat.MKV,
      });
      disposers.push(made.dispose);
      tools.inputs.set('in-0.mp4', {});
      tools.output = { format: 'matroska,webm' };
      return videoEngine.run(made.job);
    };
    expect((await run('04')).ok).toBe(true);
    expect(await run('20')).toMatchObject({ errorParams: { check: 'subtitleTimes' } });
  });
});
