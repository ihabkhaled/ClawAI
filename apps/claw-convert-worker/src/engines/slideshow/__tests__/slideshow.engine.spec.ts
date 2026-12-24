import { slideshowSettings } from '@claw/shared-convert';
import {
  FileEngineId,
  FileErrorCode,
  FileFormat,
  type FileJob,
  type FileOp,
  FileOpType,
} from '@claw/shared-types';
import sharp from 'sharp';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { testJob } from '../../../core/testing/job.fixture';
import { createSlideshowEngine, isSlideshowJob, withSlideshow } from '../slideshow.engine';
import { preparePictures } from '../slideshow-pictures.utility';
import { canvasFor, holdFrames, videoLength } from '../slideshow-plan.utility';
import { slideshowArgs } from '../slideshow-render.utility';
import { SLIDESHOW_SETTING_TRANSLATIONS } from '../slideshow-translations';
import type { SlideshowContext, SlideshowPlan } from '../slideshow.types';

const disposals: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(disposals.splice(0).map((dispose) => dispose()));
});

function picture(width = 320, height = 200): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: '#c00' } })
    .png()
    .toBuffer();
}

async function job(
  inputs: readonly { format: FileFormat; content: Buffer | string }[],
  ops: readonly FileOp[] = [],
  outputFormat = FileFormat.MP4,
): Promise<FileJob> {
  const made = await testJob({ engine: FileEngineId.VIDEO, inputs, outputFormat, ops });
  disposals.push(made.dispose);
  return made.job;
}

async function context(plan: SlideshowPlan = {}): Promise<SlideshowContext> {
  return {
    job: await job([{ format: FileFormat.PNG, content: await picture() }]),
    plan,
    settings: {
      slideshowEnabled: true,
      secondsPerImage: 3,
      audioEnabled: true,
      maxImages: 20,
      minSecondsPerImage: 1,
    },
  };
}

const png = async (): Promise<{ format: FileFormat; content: Buffer }> => ({
  format: FileFormat.PNG,
  content: await picture(),
});
const sound = { format: FileFormat.MP3, content: 'ID3 not really' };

describe('length and canvas', () => {
  it('gives each picture the set time without sound and follows the sound with it', async () => {
    const plain = await context();
    expect(videoLength(plain, 4, null)).toBe(12);
    expect(videoLength(plain, 4, 30)).toBe(30);
    expect(videoLength(plain, 4, 2)).toBe(4);
    expect(holdFrames(3, 10, 30).reduce((sum, hold) => sum + hold, 0)).toBe(300);
  });

  it('refuses a length over the limit with the number instead of cutting', async () => {
    const plain = await context();
    expect(() => videoLength(plain, 3, 61)).toThrow(FileErrorCode.LIMIT_EXCEEDED);
    expect(() => videoLength(plain, 25, null)).toThrow(FileErrorCode.LIMIT_EXCEEDED);
  });

  it('obeys a named end or refuses it', async () => {
    const named = await context({ trim: { type: FileOpType.TRIM, endSec: 10 } });
    expect(videoLength(named, 5, null)).toBe(10);
    expect(() => videoLength(named, 11, null)).toThrow(FileErrorCode.LIMIT_EXCEEDED);
  });

  it('keeps the shape of the first picture inside the height cap', async () => {
    const plain = await context();
    expect(canvasFor(plain, { width: 4000, height: 3000 })).toEqual({ width: 960, height: 720 });
    expect(canvasFor(plain, { width: 1080, height: 1920 })).toEqual({ width: 720, height: 1280 });
    expect(canvasFor(plain, { width: 1, height: 1 })).toEqual({ width: 144, height: 144 });
    const tall = await context({ resize: { type: FileOpType.RESIZE, width: 2000 } });
    expect(() => canvasFor(tall, { width: 10, height: 10 })).toThrow(FileErrorCode.LIMIT_EXCEEDED);
  });
});

describe('pictures', () => {
  it('writes same-sized frames without metadata and notes what was lost', async () => {
    const turned = await sharp({
      create: { width: 400, height: 200, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    })
      .withMetadata({ orientation: 6 })
      .png()
      .toBuffer();
    const base = await context({ metadata: { type: FileOpType.METADATA, keep: true } });
    const made = await job([{ format: FileFormat.PNG, content: turned }, await png()]);
    const prepared = await preparePictures(
      { ...base, job: made },
      made.inputs.map((input, index) => ({ ...input, index })),
    );
    const sizes = await Promise.all(prepared.frames.map((frame) => sharp(frame).metadata()));
    expect(sizes.map((size) => [size.width, size.height, size.hasAlpha])).toEqual([
      [200, 400, false],
      [200, 400, false],
    ]);
    expect(sizes[0]?.orientation).toBeUndefined();
    expect(prepared.lossNotes).toEqual(['quality', 'transparency', 'metadata']);
  });

  it.each([
    ['text', 'hello'],
    [
      'svg that points outside',
      '<svg xmlns="http://www.w3.org/2000/svg"><image href="/etc/passwd"/></svg>',
    ],
    ['a cut-off png', Buffer.from('89504e470d0a1a0a0000000d4948445200', 'hex')],
  ])('refuses %s named .png', async (_name, content) => {
    const made = await job([{ format: FileFormat.PNG, content }]);
    await expect(createSlideshowEngine().run(made)).resolves.toMatchObject({
      ok: false,
      errorCode: FileErrorCode.SOURCE_CORRUPT,
    });
  });

  it('refuses too many pixels before decoding', async () => {
    const made = await job([await png()]);
    const small = { ...made, limits: { ...made.limits, maxPixels: 100 } };
    await expect(createSlideshowEngine().run(small)).resolves.toMatchObject({
      errorCode: FileErrorCode.LIMIT_EXCEEDED,
      errorParams: { limit: 'pixels', max: 100 },
    });
  });
});

describe('refusals before any file is opened', () => {
  const run = async (made: FileJob, overrides = {}): Promise<unknown> =>
    createSlideshowEngine(overrides).run(made);

  it('refuses two sounds, sound alone, too many pictures and unknown ops', async () => {
    await expect(run(await job([await png(), sound, sound]))).resolves.toMatchObject({
      errorCode: FileErrorCode.UNSUPPORTED_FORMAT,
    });
    await expect(run(await job([sound]))).resolves.toMatchObject({
      errorCode: FileErrorCode.SOURCE_MISSING,
    });
    await expect(
      run(await job([await png(), await png()]), { maxImages: 1 }),
    ).resolves.toMatchObject({ errorParams: { limit: 'pictures', got: 2, max: 1 } });
    await expect(run(await job([await png()], [{ type: FileOpType.MUTE }]))).resolves.toMatchObject(
      {
        errorCode: FileErrorCode.UNSUPPORTED_FORMAT,
      },
    );
  });

  it('obeys the switches and checks numbers and order', async () => {
    const off = { errorCode: FileErrorCode.ENGINE_UNAVAILABLE };
    await expect(run(await job([await png()]), { slideshowEnabled: false })).resolves.toMatchObject(
      off,
    );
    await expect(
      run(await job([await png(), sound]), { audioEnabled: false }),
    ).resolves.toMatchObject(off);
    const bad: FileOp[] = [
      { type: FileOpType.TRIM, endSec: Number.NaN },
      { type: FileOpType.TRIM, startSec: 5 },
      { type: FileOpType.MERGE, order: [1, 1] },
      { type: FileOpType.RESIZE, width: -5 },
    ];
    for (const op of bad) {
      await expect(run(await job([await png()], [op]))).resolves.toMatchObject({ ok: false });
    }
  });
});

describe('routing and arguments', () => {
  it('sends picture jobs to the slideshow and everything else to video', async () => {
    const video = {
      id: FileEngineId.VIDEO,
      supports: () => false,
      run: vi.fn().mockResolvedValue({ ok: false, errorCode: FileErrorCode.BUSY }),
    };
    const both = withSlideshow(video);
    expect(both.id).toBe(FileEngineId.VIDEO);
    expect(both.supports(FileFormat.MP3, null, FileFormat.MP4)).toBe(true);
    expect(both.supports(FileFormat.PNG, null, FileFormat.MP3)).toBe(false);
    const clip = await job([{ format: FileFormat.MP4, content: 'x' }]);
    expect(isSlideshowJob(clip)).toBe(false);
    await both.run(clip);
    expect(video.run).toHaveBeenCalledOnce();
    expect(isSlideshowJob(await job([await png(), sound]))).toBe(true);
  });

  it('builds argument arrays with local protocols only and no source metadata', async () => {
    const args = slideshowArgs(await context(), {
      frames: ['a.png', 'b.png'],
      holds: [90, 90],
      sound: { path: 's.mp3', format: FileFormat.MP3, startSec: 1, lengthSec: 4 },
      lengthSec: 6,
      target: 'out.mp4',
    });
    expect(args.join(' ')).toContain('-map_metadata -1');
    expect(args).toContain('file:out.mp4');
    expect(args.filter((arg) => arg === '-protocol_whitelist')).toHaveLength(3);
    expect(args[args.indexOf('-filter_complex') + 1]).toContain('concat=n=2:v=1:a=0[v];[2:a:0]');
  });

  it('has every setting in 13 languages', () => {
    const keys = Object.values(slideshowSettings.settings).map((setting) => setting.key);
    expect(Object.keys(SLIDESHOW_SETTING_TRANSLATIONS).sort()).toEqual([...keys].sort());
    for (const texts of Object.values(SLIDESHOW_SETTING_TRANSLATIONS)) {
      expect(Object.values(texts).filter(Boolean)).toHaveLength(13);
    }
  });
});
