import { FileEngineId, FileFormat } from '@claw/shared-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MEDIA_DECODERS, MEDIA_MAX_TRACKS } from '../constants/media.constants';
import { ToolStatus } from '../enums/tool-status.enum';
import { readableCopy } from '../media/readable-copy.utility';
import { testJob } from '../testing/job.fixture';
import type { ToolResult } from '../types/process.types';

type Tracks = { video: boolean[]; audio: boolean[] };

/** One entry per track of a kind: true when its decoder is on the allow-list. */
const fake = vi.hoisted(() => ({
  tracks: { video: [true], audio: [true] } as { video: boolean[]; audio: boolean[] },
  calls: [] as string[][],
  status: 'ok' as string,
}));

vi.mock('../process/run-tool.utility', () => ({
  runTool: (_tool: string, args: readonly string[]): Promise<ToolResult> => {
    fake.calls.push([...args]);
    const answer = (status: ToolStatus, stderr = ''): Promise<ToolResult> =>
      Promise.resolve({ status, exitCode: 0, stdout: Buffer.alloc(0), stderr });
    if (fake.status !== 'ok') {
      return answer(fake.status as ToolStatus);
    }
    const map = args.includes('-map') ? args[args.indexOf('-map') + 1] : undefined;
    const [, kind, at] = /^0:([va]):(\d+)$/u.exec(map ?? '') ?? [];
    const list = kind === 'v' ? fake.tracks.video : fake.tracks.audio;
    const tracks = args.filter((_, index) => args[index - 1] === '-map');
    // A copy of the readable tracks: nothing is decoded, so it never fails on a decoder.
    if (args.includes('copy')) {
      return answer(tracks.length > 0 ? ToolStatus.OK : ToolStatus.FAILED);
    }
    if (kind === undefined || at === undefined || Number(at) >= list.length) {
      return answer(ToolStatus.FAILED, "Stream map '0:a:9' matches no streams.");
    }
    return list[Number(at)] === true
      ? answer(ToolStatus.OK)
      : answer(
          ToolStatus.FAILED,
          "[dca @ 0x1] Codec (dca) not on whitelist 'h264'\nError while opening decoder for input stream #0:1",
        );
  },
}));

let scratch: Awaited<ReturnType<typeof testJob>>;

function reset(tracks: Tracks): void {
  fake.tracks = tracks;
  fake.calls = [];
  fake.status = 'ok';
}

const maps = (): string[] =>
  (fake.calls.find((args) => args.includes('copy')) ?? []).filter(
    (_, at, all) => all[at - 1] === '-map',
  );

beforeEach(async () => {
  reset({ video: [true], audio: [true] });
  scratch = await testJob({
    engine: FileEngineId.VIDEO,
    inputs: [{ format: FileFormat.MKV, content: 'x' }],
    outputFormat: FileFormat.MP4,
  });
});

afterEach(async () => {
  await scratch.dispose();
});

describe('readableCopy', () => {
  it('copies only the tracks that can be read and says a track was left out', async () => {
    reset({ video: [true], audio: [false, true] });
    const copy = await readableCopy(scratch.job, scratch.job.inputs[0]?.path ?? '', 0, 'video');
    expect(copy).toMatchObject({ ok: true, notes: ['trackLeftOut'] });
    expect(maps()).toEqual(['0:v:0', '0:a:1']);
  });

  it('keeps the picture and says so when no sound can be read', async () => {
    reset({ video: [true], audio: [false] });
    const copy = await readableCopy(scratch.job, scratch.job.inputs[0]?.path ?? '', 0, 'video');
    expect(copy).toMatchObject({ ok: true, notes: ['soundUnreadable'] });
    expect(maps()).toEqual(['0:v:0']);
  });

  it('has nothing to make when the wanted kind of track cannot be read', async () => {
    reset({ video: [true], audio: [false] });
    const sound = await readableCopy(scratch.job, scratch.job.inputs[0]?.path ?? '', 0, 'audio');
    expect(sound).toEqual({ ok: false, reason: 'nothing' });
    reset({ video: [false], audio: [true] });
    const picture = await readableCopy(scratch.job, scratch.job.inputs[0]?.path ?? '', 0, 'video');
    expect(picture).toEqual({ ok: false, reason: 'nothing' });
  });

  it('copies no picture when only sound is wanted', async () => {
    reset({ video: [true], audio: [true, false] });
    const copy = await readableCopy(scratch.job, scratch.job.inputs[0]?.path ?? '', 0, 'audio');
    expect(copy).toMatchObject({ ok: true });
    expect(maps()).toEqual(['0:a:0']);
    expect(fake.calls.some((args) => args.includes('0:v:0'))).toBe(false);
  });

  it('opens each track by itself, decoding one frame, with the allow-lists before the input', async () => {
    reset({ video: [true], audio: [false, true] });
    await readableCopy(scratch.job, scratch.job.inputs[0]?.path ?? '', 0, 'video');
    const tests = fake.calls.filter((args) => !args.includes('copy'));
    expect(tests.length).toBeGreaterThanOrEqual(4);
    for (const args of fake.calls) {
      const before = args.slice(0, args.indexOf('-i'));
      expect(before).toContain('-protocol_whitelist');
      expect(before).toContain('-format_whitelist');
      expect(before[before.lastIndexOf('-codec_whitelist') + 1]).toBe(MEDIA_DECODERS);
    }
    for (const args of tests) {
      expect(args.some((arg) => /^-frames:[va]$/u.test(arg))).toBe(true);
    }
  });

  it('looks at no more tracks of a kind than any real clip has', async () => {
    reset({ video: [true], audio: Array<boolean>(MEDIA_MAX_TRACKS + 20).fill(true) });
    await readableCopy(scratch.job, scratch.job.inputs[0]?.path ?? '', 0, 'video');
    expect(maps()).toHaveLength(1 + MEDIA_MAX_TRACKS);
    expect(fake.calls.length).toBeLessThanOrEqual(2 * MEDIA_MAX_TRACKS + 4);
  });

  it('hands a tool that timed out back to the caller', async () => {
    fake.status = ToolStatus.TIMED_OUT;
    const copy = await readableCopy(scratch.job, scratch.job.inputs[0]?.path ?? '', 0, 'video');
    expect(copy).toMatchObject({ ok: false, reason: 'tool' });
  });
});
