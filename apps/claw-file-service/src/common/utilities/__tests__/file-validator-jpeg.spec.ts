// A JPEG starts with FF D8 and then any marker: ffmpeg writes a comment first, Photoshop its own block.

import { validateMagicBytes } from '../file-validator.utility';

describe('the first bytes of a JPEG', () => {
  it.each([
    ['JFIF', 'ffd8ffe0'],
    ['Exif', 'ffd8ffe1'],
    ['a comment first, as ffmpeg writes', 'ffd8fffe'],
    ['Photoshop', 'ffd8ffed'],
    ['a quantization table', 'ffd8ffdb'],
    ['a frame header', 'ffd8ffc0'],
    ['a Huffman table', 'ffd8ffc4'],
  ])('are accepted: %s', async (_name, head) => {
    const { valid } = await validateMagicBytes(Buffer.from(`${head}0010`, 'hex'), 'image/jpeg');
    expect(valid).toBe(true);
  });

  it.each([
    ['a script', Buffer.from('<script>').toString('hex')],
    ['a PNG', '89504e470d0a1a0a'],
    ['a program', '4d5a9000'],
    ['only the first marker', 'ffd8'],
    ['no marker after it', 'ffd8ff00'],
  ])('are refused: %s', async (_name, head) => {
    const { valid } = await validateMagicBytes(Buffer.from(head, 'hex'), 'image/jpeg');
    expect(valid).toBe(false);
  });
});
