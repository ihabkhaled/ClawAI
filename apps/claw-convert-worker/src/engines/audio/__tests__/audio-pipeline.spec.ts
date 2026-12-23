import { writeFile } from 'node:fs/promises';

import {
  FileEngineId,
  FileErrorCode,
  FileFormat,
  type FileOp,
  FileOpType,
} from '@claw/shared-types';

import type { ToolStatus } from '../../../core/enums/tool-status.enum';
import { testJob } from '../../../core/testing/job.fixture';
import type { ToolResult } from '../../../core/types/process.types';
import { MEDIA_DECODERS, MEDIA_DEMUXERS } from '../../../core/constants/media.constants';
import { audioEngine } from '../audio.engine';

/** ffmpeg is not on a developer machine; the real programs are checked in the container. */
const fake = vi.hoisted(() => ({
  seconds: 2,
  codec: 'mp3' as string | null,
  codecTag: '',
  encodeStatus: 'ok',
  probeStatus: 'ok',
  probeStderr: '',
  /** Every program that was run, with its arguments. */
  calls: [] as { tool: string; args: readonly string[] }[],
  formatName: 'mp3',
  declaredSec: undefined as number | undefined,
  walkStatus: 'ok',
  walkStderr: '',
  /** What each encode writes; the last one repeats. */
  writes: [] as number[],
  bitrates: [] as string[],
  /** The input's own probe fails on an unlisted decoder; the copy of the readable tracks is fine. */
  unlistedInput: false,
  /** Which tracks of the source can be opened, one entry each (false: decoder not on the list). */
  tracks: [true] as boolean[],
}));

function reply(status: string, stdout = '', stderr = ''): ToolResult {
  return {
    status: status as ToolStatus,
    exitCode: status === 'ok' ? 0 : 1,
    stdout: Buffer.from(stdout),
    stderr,
  };
}

vi.mock('../../../core/process/run-tool.utility', () => ({
  runTool: async (tool: string, args: readonly string[]): Promise<ToolResult> => {
    const last = args.at(-1) ?? '';
    fake.calls.push({ tool, args });
    if (tool === 'ffprobe') {
      if (fake.unlistedInput && last.includes('in-')) {
        return reply('failed', '', "[dca @ 0x1] Codec (dca) not on whitelist 'aac,mp3float'");
      }
      const output = last.includes('out-');
      const codec = output ? 'mp3' : fake.codec;
      return reply(
        fake.probeStatus,
        JSON.stringify({
          streams: codec
            ? [{ codec_type: 'audio', codec_name: codec, codec_tag_string: fake.codecTag }]
            : [{ codec_type: 'video', codec_name: 'h264' }],
          format: output
            ? { format_name: 'mp3' }
            : { format_name: fake.formatName, duration: fake.declaredSec },
        }),
        fake.probeStderr,
      );
    }
    if (args.some((arg) => arg.startsWith('-frames:')) && last === '-') {
      const track = Number(/^0:a:(\d+)$/u.exec(args[args.indexOf('-map') + 1] ?? '')?.[1]);
      const readable = fake.tracks.at(track);
      if (readable === undefined) {
        return reply('failed', '', "Stream map '0:a:9' matches no streams.");
      }
      return readable ? reply('ok') : reply('failed', '', "Codec (dca) not on whitelist 'aac'");
    }
    if (args.includes('copy') && !args.includes('-xerror')) {
      await writeFile(last.replace('file:', ''), 'x'.repeat(50));
      return reply('ok');
    }
    if (args.includes('-progress')) {
      return reply('ok', `out_time_us=${String(fake.seconds * 1_000_000)}\n`);
    }
    if (args.includes('-xerror')) {
      return reply(fake.walkStatus, '', fake.walkStderr);
    }
    fake.bitrates.push(args.at(args.indexOf('-b:a') + 1) ?? '');
    const size = fake.writes.length > 1 ? fake.writes.shift() : fake.writes[0];
    await writeFile(last.replace('file:', ''), 'x'.repeat(size ?? 7));
    return reply(fake.encodeStatus);
  },
}));

const disposers: (() => Promise<void>)[] = [];

beforeEach(() => {
  Object.assign(fake, {
    seconds: 2,
    codec: 'mp3',
    codecTag: '',
    encodeStatus: 'ok',
    probeStatus: 'ok',
    probeStderr: '',
    calls: [],
    formatName: 'mp3',
    declaredSec: undefined,
    walkStatus: 'ok',
    walkStderr: '',
    writes: [],
    bitrates: [],
    unlistedInput: false,
    tracks: [true],
  });
});

afterEach(async () => {
  await Promise.all(disposers.splice(0).map((dispose) => dispose()));
});

async function run(
  ops: readonly FileOp[] = [],
  inputs = 1,
  source: { format: FileFormat; content: Buffer | string } = {
    format: FileFormat.MP3,
    content: 'x'.repeat(99),
  },
) {
  const { job, dispose } = await testJob({
    engine: FileEngineId.AUDIO,
    inputs: Array.from({ length: inputs }, () => source),
    outputFormat: FileFormat.MP3,
    ops,
  });
  disposers.push(dispose);
  return audioEngine.run(job);
}

describe('audio pipeline', () => {
  it('gives one output per input, or one for a merge', async () => {
    const batch = await run([], 2);
    expect(batch.ok && batch.outputs).toHaveLength(2);
    fake.seconds = 2;
    const trimmed = await run([{ type: FileOpType.TRIM, startSec: 0, endSec: 2 }]);
    expect(trimmed).toMatchObject({ ok: true });
  });

  it('refuses over five minutes with the number, alone or added up', async () => {
    fake.seconds = 301;
    expect(await run()).toMatchObject({
      errorCode: FileErrorCode.LIMIT_EXCEEDED,
      errorParams: { limit: 'durationSec', max: 300, got: 301 },
    });
    fake.seconds = 200;
    expect(await run([{ type: FileOpType.MERGE }], 2)).toMatchObject({
      errorParams: { limit: 'durationSec', max: 300, got: 400 },
    });
  });

  it('refuses a trim past the end with the real length', async () => {
    expect(await run([{ type: FileOpType.TRIM, endSec: 90 }])).toMatchObject({
      errorParams: { limit: 'trimEndSec', max: 2, got: 90 },
    });
  });

  it('answers honestly for no audio, DRM, a broken file, a timeout and a wrong length', async () => {
    fake.codec = null;
    expect(await run()).toMatchObject({ errorCode: FileErrorCode.NO_AUDIO_TRACK });
    Object.assign(fake, { codec: 'aac', codecTag: 'drms' });
    expect(await run()).toMatchObject({ errorCode: FileErrorCode.PROTECTED_CONTENT });
    Object.assign(fake, { codecTag: '', probeStatus: 'failed' });
    expect(await run()).toMatchObject({ errorCode: FileErrorCode.SOURCE_CORRUPT });
    Object.assign(fake, { probeStatus: 'ok', encodeStatus: 'timed_out' });
    expect(await run()).toMatchObject({ errorCode: FileErrorCode.TIMEOUT });
    fake.encodeStatus = 'ok';
    expect(await run([{ type: FileOpType.SPEED, factor: 2 }])).toMatchObject({
      errorCode: FileErrorCode.VERIFY_FAILED,
    });
  });
});

describe('audio decoders', () => {
  it('lets every input of ffmpeg and ffprobe open only the allowed decoders and containers', async () => {
    await run([], 2);
    const inputs = fake.calls.filter(({ args }) => args.includes('-i'));
    expect(inputs.length).toBeGreaterThan(2);
    for (const { args } of inputs) {
      const at = args.indexOf('-i');
      expect(args.slice(0, at)).toEqual(
        expect.arrayContaining([
          '-codec_whitelist',
          MEDIA_DECODERS,
          '-format_whitelist',
          MEDIA_DEMUXERS,
        ]),
      );
    }
  });

  it('refuses a codec outside the list as an unsupported source, never as an unavailable engine', async () => {
    fake.probeStatus = 'failed';
    fake.probeStderr = "[adpcm_yamaha @ 0x1] Codec (adpcm_yamaha) not on whitelist 'aac,mp3float'";
    const result = await run();
    expect(result).toMatchObject({
      ok: false,
      errorCode: FileErrorCode.UNSUPPORTED_SOURCE,
      errorParams: { check: 'codec' },
    });
  });

  it('opens no container that no engine reads', () => {
    for (const name of ['ass', 'hls', 'concat', 'dash', 'image2', 'rtsp', 'sdp']) {
      expect(MEDIA_DEMUXERS.split(',')).not.toContain(name);
    }
  });
});

describe('audio tracks it will not open', () => {
  const video = { format: FileFormat.MKV, content: 'x'.repeat(99) };

  beforeEach(() => {
    fake.unlistedInput = true;
    fake.formatName = 'matroska,webm';
  });

  it('makes the sound from a file whose first sound track cannot be read, and says so', async () => {
    fake.tracks = [false, true];
    const result = await run([], 1, video);
    expect(result).toMatchObject({ ok: true, info: { notes: ['trackLeftOut'] } });
    const copy = fake.calls.find(({ args }) => args.includes('copy') && args.includes('matroska'));
    expect(copy?.args).toEqual(expect.arrayContaining(['0:a:1']));
    expect(copy?.args).not.toContain('0:a:0');
    expect(copy?.args).not.toContain('0:v:0');
  });

  it('refuses a file whose only sound cannot be read: nothing asked for can be made', async () => {
    fake.tracks = [false];
    expect(await run([], 1, video)).toMatchObject({
      ok: false,
      errorCode: FileErrorCode.UNSUPPORTED_SOURCE,
      errorParams: { check: 'codec' },
    });
  });

  it('adds no note to a file that was read as it was', async () => {
    fake.unlistedInput = false;
    expect(await run([], 1, video)).not.toHaveProperty('info');
  });
});

describe('audio size', () => {
  const source = { format: FileFormat.MP3, content: 'x'.repeat(40_000) };

  it('goes down in bitrate until the file fits', async () => {
    fake.writes = [25_000, 21_000, 19_000];
    const answer = await run([{ type: FileOpType.COMPRESS, targetBytes: 20_000 }], 1, source);
    expect(answer).toMatchObject({ ok: true, outputs: [{ bytes: 19_000 }] });
    expect(fake.bitrates).toEqual(['64k', '48k', '40k']);
  });

  it('names the smallest size it really made when nothing fits', async () => {
    fake.writes = [9000];
    const answer = await run([{ type: FileOpType.COMPRESS, targetBytes: 100 }], 1, source);
    expect(answer).toMatchObject({
      errorCode: FileErrorCode.TARGET_SIZE_UNREACHABLE,
      errorParams: { minBytes: 9000 },
    });
  });

  it('makes "smaller" smaller, also when the usual bitrate would not', async () => {
    fake.writes = [41_000, 39_000];
    expect(await run([{ type: FileOpType.COMPRESS }], 1, source)).toMatchObject({ ok: true });
    expect(fake.bitrates).toEqual(['128k', '112k']);
  });

  it('says the output was too large when the kernel stopped the encoder there', async () => {
    const { maxOutputBytes: max } = (
      await testJob({
        engine: FileEngineId.AUDIO,
        inputs: [source],
        outputFormat: FileFormat.MP3,
      }).then(async ({ job, dispose }) => {
        await dispose();
        return job;
      })
    ).limits;
    Object.assign(fake, { encodeStatus: 'failed', writes: [max] });
    expect(await run([], 1, source)).toMatchObject({
      errorCode: FileErrorCode.LIMIT_EXCEEDED,
      errorParams: { limit: 'outputBytes', max },
    });
  });
});

/** Numbers and messages below are what ffmpeg 7 answered for real files cut at a third. */
describe('audio cut off half way', () => {
  const source = (format: FileFormat, content = 'x'): { format: FileFormat; content: string } => ({
    format,
    content,
  });
  const MOV = 'mov,mp4,m4a,3gp,3g2,mj2';
  const cut = { ok: false, errorCode: FileErrorCode.SOURCE_CORRUPT };

  it('refuses a FLAC or M4A that decodes far shorter than it states', async () => {
    Object.assign(fake, { seconds: 19.85, declaredSec: 60, formatName: 'flac' });
    expect(await run([], 1, source(FileFormat.FLAC))).toMatchObject({
      ...cut,
      errorParams: { check: 'duration', max: 60, got: 20 },
    });
    fake.formatName = MOV;
    expect(await run([], 1, source(FileFormat.M4A))).toMatchObject(cut);
  });

  it('refuses a cut MP3 that states its length, never one whose length is a guess', async () => {
    Object.assign(fake, { seconds: 20, declaredSec: 60 });
    const id3 = 'ID3\u0003\u0000\u0000\u0000\u0000\u0000\u0005title';
    expect(await run([], 1, source(FileFormat.MP3, `${id3}frame-Xing-rest`))).toMatchObject(cut);
    expect(await run([], 1, source(FileFormat.MP3, 'frame without it'))).toMatchObject({
      ok: true,
    });
  });

  it('refuses a cut video by its packets, and keeps one whose sound is just shorter', async () => {
    Object.assign(fake, { seconds: 20, declaredSec: 60, formatName: MOV });
    expect(await run([], 1, source(FileFormat.MP4))).toMatchObject({ ok: true });
    fake.walkStatus = 'failed';
    expect(await run([], 1, source(FileFormat.MP4))).toMatchObject(cut);
    Object.assign(fake, {
      walkStatus: 'ok',
      walkStderr: '[matroska,webm @ 0x5] File ended prematurely',
      formatName: 'matroska,webm',
    });
    expect(await run([], 1, source(FileFormat.WEBM))).toMatchObject(cut);
  });

  it('refuses a WAV whose header promises more than there is', async () => {
    const wav = (stated: number, there: number): { format: FileFormat; content: Buffer } => {
      const size = Buffer.alloc(4);
      size.writeUInt32LE(stated);
      const head = `RIFF....WAVELIST\u0003\u0000\u0000\u0000abc\u0000data${size.toString('latin1')}`;
      return { format: FileFormat.WAV, content: Buffer.from(head + 'x'.repeat(there), 'latin1') };
    };
    Object.assign(fake, { seconds: 10, formatName: 'wav' });
    expect(await run([], 1, wav(16_000, 8000))).toMatchObject({
      ...cut,
      errorParams: { check: 'duration', max: 20, got: 10 },
    });
    expect(await run([], 1, wav(8192, 8192))).toMatchObject({ ok: true });
    // What SoX and arecord write when the size is not known yet.
    expect(await run([], 1, wav(0x7f_ff_00_00, 8192))).toMatchObject({ ok: true });
  });

  it('accepts a small difference and a file that states nothing', async () => {
    Object.assign(fake, { seconds: 59.5, declaredSec: 60, formatName: 'flac' });
    expect(await run([], 1, source(FileFormat.FLAC))).toMatchObject({ ok: true });
    fake.declaredSec = undefined;
    expect(await run([], 1, source(FileFormat.FLAC))).toMatchObject({ ok: true });
  });
});
