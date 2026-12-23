import { OUTPUT_VERIFY_SETTINGS, verifyLimitsFrom } from '@claw/shared-output-verify';
import { FileFormat } from '@claw/shared-types';
import JSZip from 'jszip';
import sharp from 'sharp';

import { FORMAT_BY_DETECTED_MIME, UNKNOWN_MIME } from '../../constants/file-transform.constants';
import { formatFamily, formatMime } from '../format-lookup.utility';
import { assertOutput } from '../output-check.utility';

const limits = verifyLimitsFrom((definition) => definition.default as never);
const check = (bytes: Buffer | string, format: FileFormat, isOpaque = false): Promise<void> =>
  assertOutput(Buffer.from(bytes), format, isOpaque, limits);
const picture = sharp({ create: { width: 3, height: 2, channels: 3, background: 'red' } });

describe('assertOutput', () => {
  it.each([FileFormat.PNG, FileFormat.WEBP, FileFormat.TIFF, FileFormat.GIF] as const)(
    'accepts a real %s and refuses a cut one',
    async (format) => {
      const bytes = await picture.clone().toFormat(format).toBuffer();

      await expect(check(bytes, format)).resolves.toBeUndefined();
      await expect(check(bytes.subarray(0, 20), format)).rejects.toThrow();
    },
  );

  it('refuses bytes of another format, opaque or not', async () => {
    const png = await picture.clone().png().toBuffer();

    await expect(check(png, FileFormat.WEBP)).rejects.toMatchObject({ errorCode: 'VERIFY_FAILED' });
    await expect(check(png, FileFormat.PDF, true)).rejects.toMatchObject({
      errorCode: 'VERIFY_FAILED',
    });
  });

  it('accepts a cleaned drawing and refuses one that can run something', async () => {
    const drawing = (inner: string): string =>
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9">${inner}</svg>`;

    await expect(check(drawing('<rect width="9"/>'), FileFormat.SVG)).resolves.toBeUndefined();
    for (const active of [
      '<script>1</script>',
      '<rect onload="x()"/>',
      '<foreignObject/>',
      '<a href="javascript:x()"/>',
    ]) {
      await expect(check(drawing(active), FileFormat.SVG)).rejects.toMatchObject({
        errorParams: expect.objectContaining({ reason: 'active_content' }),
      });
    }
    await expect(check('<html></html>', FileFormat.SVG)).rejects.toThrow();
  });

  it('proves an EPUB is one, not just any ZIP', async () => {
    const zip = await new JSZip().file('a.txt', 'x').generateAsync({ type: 'nodebuffer' });
    const book = await new JSZip()
      .file('mimetype', 'application/epub+zip', { compression: 'STORE' })
      .file('META-INF/container.xml', '<container/>')
      .generateAsync({ type: 'nodebuffer' });

    await expect(check(zip, FileFormat.EPUB)).rejects.toThrow();
    // It is marked as a book, but no book is inside.
    await expect(check(book, FileFormat.EPUB)).rejects.toMatchObject({
      errorCode: 'VERIFY_FAILED',
    });
  });

  it('only proves the type and the size of a locked file', async () => {
    const locked = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(200, 0x91)]);

    await expect(check(locked, FileFormat.PDF, true)).resolves.toBeUndefined();
    await expect(check(locked, FileFormat.PDF)).rejects.toThrow();
    const small = verifyLimitsFrom((definition) =>
      definition.key === OUTPUT_VERIFY_SETTINGS.maxBytes.key
        ? (100 as never)
        : (definition.default as never),
    );
    await expect(assertOutput(locked, FileFormat.PDF, true, small)).rejects.toMatchObject({
      errorCode: 'LIMIT_EXCEEDED',
      errorParams: { limit: 100, got: locked.length, what: 'bytes' },
    });
  });

  it('an ICO is known by its own signature', async () => {
    const png = await picture.clone().png().toBuffer();
    // One 3x2 picture: the count, its size, then where its bytes are.
    const directory = Buffer.from([0, 0, 1, 0, 1, 0, 3, 2, 0, 0, 1, 0, 24, 0, ...Buffer.alloc(8)]);
    directory.writeUInt32LE(png.length, 14);
    directory.writeUInt32LE(directory.length, 18);
    const icon = Buffer.concat([directory, png]);

    await expect(check(icon, FileFormat.ICO)).resolves.toBeUndefined();
    await expect(check(icon.subarray(0, 40), FileFormat.ICO)).rejects.toThrow();
    await expect(check('GIF89a', FileFormat.ICO)).rejects.toThrow();
  });
});

describe('the format tables', () => {
  it.each(Object.values(FileFormat))('%s has a type and a family', (format) => {
    expect(formatMime(format)).not.toBe(UNKNOWN_MIME);
    expect(formatFamily(format)).toBeDefined();
  });

  it('a detected type leads back to its format', () => {
    expect(FORMAT_BY_DETECTED_MIME.get('image/jpeg')).toBe(FileFormat.JPG);
    expect(FORMAT_BY_DETECTED_MIME.get('audio/ogg')).toBe(FileFormat.OGG);
    expect(FORMAT_BY_DETECTED_MIME.get('application/gzip')).toBe(FileFormat.GZ);
  });
});
