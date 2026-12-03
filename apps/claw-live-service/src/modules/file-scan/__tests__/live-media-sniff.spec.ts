// The first-bytes check of everything Live hands ffmpeg: the families `FFMPEG_INPUT_GUARD` allows, and nothing that
// names more files or is not media.

import { isRiffWave, liveMediaSniff } from '../utilities/live-media-sniff.utility';

const box = (type: string): Buffer =>
  Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from(type), Buffer.alloc(16)]);
const transport = (): Buffer => {
  const bytes = Buffer.alloc(188 * 3, 0xff);
  for (const at of [0, 188, 376]) bytes[at] = 0x47;
  return bytes;
};
const wav = (): Buffer =>
  Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVEfmt ')]);

describe('liveMediaSniff', () => {
  it.each([
    ['an MP4 init segment', box('ftyp'), 'ISO_BMFF'],
    ['a CMAF segment', box('styp'), 'ISO_BMFF'],
    ['a bare fragment', box('moof'), 'ISO_BMFF'],
    ['a QuickTime file that opens with mdat', box('mdat'), 'ISO_BMFF'],
    ['a QuickTime file that opens with wide', box('wide'), 'ISO_BMFF'],
    ['an MP4 that opens with free', box('free'), 'ISO_BMFF'],
    ['an MP4 that opens with skip', box('skip'), 'ISO_BMFF'],
    ['a QuickTime file that opens with pnot', box('pnot'), 'ISO_BMFF'],
    ['a file that opens with junk', box('junk'), 'ISO_BMFF'],
    ['a WebM or Matroska file', Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f]), 'EBML'],
    ['an MPEG transport stream segment', transport(), 'MPEG_TS'],
    ['a Flash video', Buffer.from([0x46, 0x4c, 0x56, 0x01, 5, 0, 0, 0, 9]), 'FLV'],
    ['an Ogg stream', Buffer.from('OggS\0\x02'), 'OGG'],
    ['a FLAC stream', Buffer.from('fLaC\0\0\0\x22'), 'FLAC'],
    ['a WAV file', wav(), 'WAV'],
    ['a packed audio segment that opens with an ID3 tag', Buffer.from('ID3\x04\0\0\0\0'), 'ID3'],
    ['an AC-3 stream', Buffer.from([0x0b, 0x77, 0x12, 0x34]), 'AC3'],
    ['an ADTS or MP3 frame', Buffer.from([0xff, 0xf1, 0x50, 0x80]), 'MPEG_AUDIO'],
  ] as const)('takes %s as %s', (_name, head, family) => {
    expect(liveMediaSniff(head)).toBe(family);
  });

  it.each([
    ['an HLS playlist', Buffer.from('#EXTM3U\n#EXT-X-VERSION:3\n#EXTINF:6,\nseg1.ts\n')],
    ['a concat script', Buffer.from("ffconcat version 1.0\nfile '/etc/passwd'\n")],
    ['an HTML page', Buffer.from('<!DOCTYPE html><html><body>403 Forbidden</body></html>')],
    ['a ZIP archive', Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0, 0, 0, 0, 0])],
    ['a Windows program', Buffer.from('MZ\x90\x00\x03\x00\x00\x00\x04\x00\x00\x00')],
    ['a Linux program', Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0, 0, 0, 0, 0])],
    ['a PNG picture', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])],
    ['a script that starts with G', Buffer.from('GET /index HTTP/1.1\r\n'.repeat(40))],
    ['text', Buffer.from('TS')],
    ['an empty buffer', Buffer.alloc(0)],
    ['one byte', Buffer.from([0xff])],
  ])('refuses %s', (_name, head) => {
    expect(liveMediaSniff(head)).toBeNull();
  });
});

describe('isRiffWave', () => {
  it('needs RIFF and WAVE, nothing else is a WAV', () => {
    expect(isRiffWave(wav())).toBe(true);
    expect(
      isRiffWave(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('AVI ')])),
    ).toBe(false);
    expect(isRiffWave(Buffer.from('RIFF'))).toBe(false);
    expect(isRiffWave(Buffer.alloc(0))).toBe(false);
  });
});
