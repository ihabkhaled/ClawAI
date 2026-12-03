// The magic-byte check of a file a link download produced (audit gap G3): the file's own first bytes decide,
// never the extension yt-dlp gave it. It takes every container a download can be (MP4/MOV, Matroska/WebM,
// MPEG-TS, FLV: `HIGHLIGHT_SOURCE_EXTENSIONS`), and nothing that names more files or is not a video.

import { highlightSourceSniff } from '../utilities/highlight-source-sniff.utility';
import { highlightUploadSniff } from '../utilities/highlight-upload-sniff.utility';

const box = (brand: string): Buffer =>
  Buffer.concat([
    Buffer.from([0, 0, 0, 0x18]),
    Buffer.from('ftyp'),
    Buffer.from(brand),
    Buffer.alloc(8),
  ]);

/** Three 188-byte MPEG-TS packets, each starting with the 0x47 sync byte. */
const transport = (): Buffer => {
  const bytes = Buffer.alloc(188 * 3, 0xff);
  for (const at of [0, 188, 376]) bytes[at] = 0x47;
  return bytes;
};

describe('highlightSourceSniff', () => {
  it.each([
    ['an MP4', box('isom'), 'ISO_BMFF'],
    ['a QuickTime MOV', box('qt  '), 'ISO_BMFF'],
    ['a Matroska or WebM file', Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42]), 'EBML'],
    ['an MPEG transport stream', transport(), 'MPEG_TS'],
    ['a Flash video', Buffer.from([0x46, 0x4c, 0x56, 0x01, 0x05, 0, 0, 0, 9]), 'FLV'],
  ] as const)('takes %s as %s', (_name, head, family) => {
    expect(highlightSourceSniff(head)).toBe(family);
  });

  it.each([
    ['a text file', Buffer.from('this is not a video at all, only text')],
    [
      'an HTML error page saved as .mp4',
      Buffer.from('<!DOCTYPE html><html><body>403</body></html>'),
    ],
    ['an HLS playlist', Buffer.from('#EXTM3U\n#EXT-X-VERSION:3\n')],
    ['a concat script', Buffer.from("ffconcat version 1.0\nfile '/etc/passwd'\n")],
    ['a ZIP archive', Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0, 0, 0, 0, 0])],
    ['a Windows program', Buffer.from('MZ\x90\x00\x03\x00\x00\x00\x04\x00\x00\x00')],
    ['a Linux program', Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0, 0, 0, 0, 0])],
    ['a script that starts with G', Buffer.from('GET /index HTTP/1.1\r\n'.repeat(40))],
    ['a lone 0x47 byte', Buffer.from([0x47])],
    [
      'a transport stream whose second packet has no sync byte',
      Buffer.alloc(188 * 3, 0x47).fill(0, 188, 189),
    ],
    ['an empty file', Buffer.alloc(0)],
  ])('refuses %s', (_name, head) => {
    expect(highlightSourceSniff(head)).toBeNull();
  });

  it('takes a transport stream only with its three sync bytes (a short head is not one)', () => {
    expect(highlightSourceSniff(transport().subarray(0, 376))).toBeNull();
  });

  it('adds only transport stream and Flash to what an upload accepts (an upload still refuses both)', () => {
    expect(highlightUploadSniff(transport())).toBeNull();
    expect(highlightSourceSniff(box('isom'))).toBe(highlightUploadSniff(box('isom')));
  });
});
