import sharp from 'sharp';

import { UPRIGHT_MAX_PIXELS } from '../../constants/image-edit.constants';
import { readImageDimensions } from '../image-dimensions.utility';
import { assertValidImageMask } from '../image-mask.utility';
import { toUprightImage } from '../image-orientation.utility';
import { rgbaPng, rotatedPhoto } from './fixtures/rotated-photo.fixture';

const ref = (bytes: Buffer, mimeType: string): { base64: string; mimeType: string } => ({
  base64: bytes.toString('base64'),
  mimeType,
});

/** The red channel at one pixel. */
const redAt = async (bytes: Buffer, x: number, y: number): Promise<number> => {
  const { data, info } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true });
  return data.readUInt8((y * info.width + x) * info.channels);
};

describe('a mask drawn on an EXIF-rotated photo', () => {
  it('is refused against the stored pixels, which is the bug', async () => {
    const photo = await rotatedPhoto(6);
    const mask = await rgbaPng(20, 40);
    const metadata = await sharp(photo).metadata();
    expect([metadata.width, metadata.height, metadata.orientation]).toEqual([40, 20, 6]);

    expect(() => assertValidImageMask(ref(mask, 'image/png'), ref(photo, 'image/jpeg'))).toThrow(
      /mask size differs/,
    );
  });

  it.each([5, 6, 7, 8])(
    'is accepted against the upright photo (orientation %i swaps the sides)',
    async (orientation) => {
      const upright = await toUprightImage(ref(await rotatedPhoto(orientation), 'image/jpeg'));
      const mask = await rgbaPng(20, 40);

      expect(() => assertValidImageMask(ref(mask, 'image/png'), upright)).not.toThrow();
    },
  );

  it('turns the pixels, not just the size, and drops the tag', async () => {
    // Stored: left half red. Orientation 6 shows it turned a quarter clockwise: top half red.
    const upright = await toUprightImage(ref(await rotatedPhoto(6), 'image/jpeg'));
    const bytes = Buffer.from(upright.base64, 'base64');

    expect(upright.mimeType).toBe('image/jpeg');
    expect(readImageDimensions(bytes)).toEqual({ width: 20, height: 40 });
    expect((await sharp(bytes).metadata()).orientation).toBeUndefined();
    expect(await redAt(bytes, 10, 5)).toBeGreaterThan(200);
    expect(await redAt(bytes, 10, 35)).toBeLessThan(60);
  });

  it('turns a half-turned photo (orientation 3), whose size alone looks right', async () => {
    const upright = await toUprightImage(ref(await rotatedPhoto(3), 'image/jpeg'));
    const bytes = Buffer.from(upright.base64, 'base64');

    expect(readImageDimensions(bytes)).toEqual({ width: 40, height: 20 });
    expect(await redAt(bytes, 35, 10)).toBeGreaterThan(200);
    expect(await redAt(bytes, 5, 10)).toBeLessThan(60);
  });

  it.each([
    ['an upright photo', async (): Promise<Buffer> => rotatedPhoto(1)],
    ['a PNG with no orientation', async (): Promise<Buffer> => rgbaPng(8, 8)],
    ['bytes that are not an image', async (): Promise<Buffer> => Buffer.from('not an image')],
  ])('leaves %s untouched', async (_label, make) => {
    const image = ref(await make(), 'image/png');

    await expect(toUprightImage(image)).resolves.toBe(image);
  });

  it('refuses a rotated image too large to decode, as an invalid mask', async () => {
    const side = Math.ceil(Math.sqrt(UPRIGHT_MAX_PIXELS)) + 1;
    const huge = await sharp({
      create: { width: side, height: side, channels: 3, background: '#000000' },
    })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();

    await expect(toUprightImage(ref(huge, 'image/jpeg'))).rejects.toMatchObject({
      code: 'IMAGE_MASK_INVALID',
    });
  });
});
