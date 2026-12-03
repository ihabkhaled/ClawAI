// The magic-byte check that runs before anything else touches an uploaded file (ADR-259): the file's own first
// bytes decide, never its extension, its content type or its name.

import { highlightUploadSniff } from '../utilities/highlight-upload-sniff.utility';

const box = (brand: string, size = 0x18): Buffer =>
  Buffer.concat([
    Buffer.from([0, 0, 0, size]),
    Buffer.from('ftyp'),
    Buffer.from(brand),
    Buffer.alloc(8),
  ]);

describe('highlightUploadSniff', () => {
  it.each([
    ['an MP4 (isom)', box('isom')],
    ['an MP4 (mp42)', box('mp42')],
    ['a QuickTime MOV', box('qt  ')],
    ['an MP4 with a long first box', box('M4V ', 0x20)],
  ])('takes %s as ISO base media', (_name, head) => {
    expect(highlightUploadSniff(head)).toBe('ISO_BMFF');
  });

  it.each([
    ['a Matroska or WebM file', Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81])],
    ['the bare EBML magic', Buffer.from([0x1a, 0x45, 0xdf, 0xa3])],
  ])('takes %s as EBML', (_name, head) => {
    expect(highlightUploadSniff(head)).toBe('EBML');
  });

  it.each([
    ['a text file', Buffer.from('this is not a video at all, only text')],
    ['an HLS playlist', Buffer.from('#EXTM3U\n#EXT-X-VERSION:3\n')],
    ['a concat script', Buffer.from("ffconcat version 1.0\nfile '/etc/passwd'\n")],
    ['a ZIP archive', Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0, 0, 0, 0, 0])],
    ['a PNG picture', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])],
    ['a JPEG picture', Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46])],
    ['a Windows program', Buffer.from('MZ\x90\x00\x03\x00\x00\x00\x04\x00\x00\x00')],
    ['a Linux program', Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0, 0, 0, 0, 0])],
    ['an MPEG transport stream', Buffer.from([0x47, 0x40, 0x11, 0x10, 0, 0, 0, 0, 0, 0, 0, 0])],
    ['a flash video', Buffer.from('FLV\x01\x05\x00\x00\x00\x09\x00\x00\x00')],
    ['a WAV file', Buffer.from('RIFF\x24\x08\x00\x00WAVEfmt ')],
    ['an empty file', Buffer.alloc(0)],
    ['three bytes', Buffer.from([1, 2, 3])],
    [
      'ftyp one byte too early',
      Buffer.concat([Buffer.from([0, 0, 0]), Buffer.from('ftypisom'), Buffer.alloc(6)]),
    ],
    [
      'ftyp one byte too late',
      Buffer.concat([Buffer.from([0, 0, 0, 0, 0]), Buffer.from('ftypisom'), Buffer.alloc(4)]),
    ],
  ])('refuses %s', (_name, head) => {
    expect(highlightUploadSniff(head)).toBeNull();
  });

  // Independent review RV-L, item 9: a QuickTime or MP4 file need not open with ftyp. These are the first atoms
  // ffmpeg's own MOV probe takes; the scan and ffprobe's mov,matroska,webm whitelist still decide after the sniff.
  it.each(['moov', 'mdat', 'free', 'skip', 'wide', 'pnot', 'junk'])(
    'takes a file whose first atom is %s as ISO base media',
    (atom) => {
      const head = Buffer.concat([
        Buffer.from([0, 0, 0, 0x10]),
        Buffer.from(atom),
        Buffer.alloc(8),
      ]);
      expect(highlightUploadSniff(head)).toBe('ISO_BMFF');
    },
  );

  it.each(['abcd', 'RIFF', 'ftyq', 'moo', 'MOOV', '\0\0\0\0'])(
    'does not take %j at byte 4 as a first atom',
    (atom) => {
      const head = Buffer.concat([
        Buffer.from([0, 0, 0, 0x10]),
        Buffer.from(atom),
        Buffer.alloc(8),
      ]);
      expect(highlightUploadSniff(head)).toBeNull();
    },
  );

  it('works on a view into a larger buffer (a byte offset is respected)', () => {
    const pool = Buffer.concat([Buffer.alloc(100, 1), box('isom')]);
    expect(highlightUploadSniff(pool.subarray(100))).toBe('ISO_BMFF');
    expect(highlightUploadSniff(pool.subarray(99))).toBeNull();
  });
});
