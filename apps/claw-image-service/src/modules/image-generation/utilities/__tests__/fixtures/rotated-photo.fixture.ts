import sharp from 'sharp';

/**
 * A real JPEG as a phone writes it: stored 40x20, left half red, right half
 * black, with an EXIF orientation tag saying how to turn it for display.
 */
export const rotatedPhoto = async (orientation: number): Promise<Buffer> => {
  const red = await sharp({
    create: { width: 20, height: 20, channels: 3, background: '#ff0000' },
  })
    .png()
    .toBuffer();
  return sharp({ create: { width: 40, height: 20, channels: 3, background: '#000000' } })
    .composite([{ input: red, left: 0, top: 0 }])
    .jpeg({ quality: 100 })
    .withMetadata({ orientation })
    .toBuffer();
};

/** A half-transparent RGBA PNG, the shape of a mask. */
export const rgbaPng = async (width: number, height: number): Promise<Buffer> =>
  sharp({ create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0.5 } } })
    .png()
    .toBuffer();
