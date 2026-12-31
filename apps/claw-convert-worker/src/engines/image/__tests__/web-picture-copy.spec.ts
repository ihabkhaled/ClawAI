import { readFile } from 'node:fs/promises';

import { imageEngineSettings, settingValues } from '@claw/shared-convert';
import { FileEngineId, FileFormat, FileOpType, FileResizeFit } from '@claw/shared-types';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import { testJob } from '../../../core/testing/job.fixture';
import { createImageEngine } from '../image.engine';

const MOST_BYTES = 300 * 1024;

/** A photo-like picture (noise does not compress), with a comment and a camera position in its metadata. */
async function photo(format: 'jpeg' | 'png' | 'webp', width: number, height: number) {
  const picture = sharp({
    create: {
      width,
      height,
      channels: 3,
      background: '#888',
      noise: { type: 'gaussian', mean: 128, sigma: 40 },
    },
  }).withExif({ IFD0: { ImageDescription: 'hidden-note' } });
  return picture.toFormat(format).toBuffer();
}

/** The exact job file-service sends for a picture card (ADR-359, `WebPictureService.reencode`). */
describe('the copy of a web picture', () => {
  it.each([
    [FileFormat.JPG, 'jpeg', 1_800, 1_200, 1_024, 683],
    [FileFormat.PNG, 'png', 900, 1_600, 576, 1_024],
    [FileFormat.WEBP, 'webp', 400, 300, 400, 300],
  ] as const)('%s becomes a small clean JPEG', async (format, sharpFormat, w, h, width, height) => {
    const side = Math.min(1_024, Math.max(w, h));
    const made = await testJob({
      engine: FileEngineId.IMAGE,
      inputs: [{ format, content: await photo(sharpFormat, w, h) }],
      outputFormat: FileFormat.JPG,
      ops: [
        { type: FileOpType.RESIZE, width: side, height: side, fit: FileResizeFit.CONTAIN },
        { type: FileOpType.COMPRESS, targetBytes: MOST_BYTES },
      ],
    });
    try {
      const result = await createImageEngine(settingValues(imageEngineSettings)).run(made.job);
      if (!result.ok) {
        throw new Error(result.errorCode);
      }
      const copy = await readFile(result.outputs[0].path);
      const metadata = await sharp(copy).metadata();
      expect(metadata).toMatchObject({ format: 'jpeg', width, height });
      expect(metadata.exif).toBeUndefined();
      expect(copy.length).toBeLessThanOrEqual(MOST_BYTES);
      expect(copy.includes('hidden-note')).toBe(false);
    } finally {
      await made.dispose();
    }
  });
});
