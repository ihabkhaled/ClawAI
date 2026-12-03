import { describe, expect, it } from 'vitest';
import { ScanStreamMediaClass } from '../../enums/scan-stream-media-class.enum';
import { validateMagicBytes, validateMediaClassHead } from '../file-validator.utility';

const mp4 = Buffer.concat([
  Buffer.from([0, 0, 0, 0x18]),
  Buffer.from('ftypmp42'),
  Buffer.alloc(16),
]);
const webm = Buffer.concat([
  Buffer.from([0x1a, 0x45, 0xdf, 0xa3]),
  Buffer.from('webm'),
  Buffer.alloc(8),
]);
const mkv = Buffer.concat([
  Buffer.from([0x1a, 0x45, 0xdf, 0xa3]),
  Buffer.from('matroska'),
  Buffer.alloc(8),
]);
const wav = Buffer.concat([
  Buffer.from('RIFF'),
  Buffer.alloc(4),
  Buffer.from('WAVE'),
  Buffer.alloc(8),
]);
const mp3 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(20)]);
const ogg = Buffer.concat([Buffer.from('OggS'), Buffer.alloc(20)]);
const zip = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(40)]);

const BIG = 20_000_000;
const CLASSES = [ScanStreamMediaClass.VIDEO, ScanStreamMediaClass.AUDIO];

// Transport stream packets: sync 0x47, a PID, and adaptation_field_control (byte 3, bits 4-5).
const transportStream = (packetBytes: number, packets: number, prefix = 0): Buffer => {
  const out = Buffer.alloc(prefix + packetBytes * packets, 0xff);
  for (let index = 0; index < packets; index += 1) {
    Buffer.from([0x47, 0x40, 0x11, 0x10]).copy(out, prefix + packetBytes * index);
  }
  return out;
};
// The first 13 bytes ffmpeg writes: 'FLV', version 1, flags, header size 9, PreviousTagSize0.
const flv = (flags: number, version = 1, headerSize = 9): Buffer =>
  Buffer.from([0x46, 0x4c, 0x56, version, flags, 0, 0, 0, headerSize, 0, 0, 0, 0]);
const atom = (type: string, size: number): Buffer => {
  const out = Buffer.alloc(32);
  out.writeUInt32BE(size, 0);
  out.write(type, 4, 'latin1');
  return out;
};
const longAtom = (type: string, size: bigint): Buffer => {
  const out = atom(type, 1);
  out.writeBigUInt64BE(size, 8);
  return out;
};

const REAL_CONTAINERS: readonly (readonly [string, Buffer])[] = [
  ['MPEG-TS, 188-byte packets', transportStream(188, 8)],
  ['M2TS, 192-byte packets after a 4-byte timecode', transportStream(192, 8, 4)],
  ['MPEG-TS, 204-byte packets', transportStream(204, 8)],
  ['FLV with audio and video', flv(0x05)],
  ['FLV with audio only', flv(0x04)],
  ['FLV with video only', flv(0x01)],
  ['QuickTime opening with moov', atom('moov', 1_900)],
  ['QuickTime opening with mdat', atom('mdat', 500_000)],
  ['QuickTime opening with a 64-bit mdat', longAtom('mdat', 5_000_000n)],
  ['QuickTime opening with free', atom('free', 8)],
  ['QuickTime opening with skip', atom('skip', 64)],
  ['QuickTime opening with wide', atom('wide', 8)],
  ['QuickTime opening with pnot', atom('pnot', 20)],
  ['a fragment opening with styp', atom('styp', 24)],
  ['a fragment opening with moof', atom('moof', 100)],
  ['a fragment opening with sidx', atom('sidx', 52)],
  ['QuickTime opening with junk', atom('junk', 16)],
  ['AC-3', Buffer.from([0x0b, 0x77, 0x1e, 0xf8, 0x4c, 0x40, 0x2f, 0x84])],
  ['E-AC-3', Buffer.from([0x0b, 0x77, 0x03, 0xff, 0x3f, 0x80, 0x00, 0x00])],
];

const brokenSync = transportStream(188, 8);
brokenSync[188 * 3] = 0x48;
const reservedControl = transportStream(188, 8);
reservedControl[188 * 2 + 3] = 0x00;

const LOOK_ALIKES: readonly (readonly [string, Buffer])[] = [
  ['one G at offset 0', Buffer.concat([Buffer.from('G'), Buffer.alloc(2_000, 1)])],
  ['only four transport packets', transportStream(188, 4)],
  ['a lost sync in the fourth packet', brokenSync],
  ['a reserved adaptation_field_control', reservedControl],
  ['a GIF', Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(2_000, 0)])],
  ['text that starts FLV', Buffer.from('FLV is a container format, not this file')],
  ['FLV version 2', flv(0x05, 2)],
  ['FLV with reserved flag bits', flv(0xff)],
  ['FLV with another header size', flv(0x05, 1, 13)],
  ['FLV cut before its header size', flv(0x05).subarray(0, 8)],
  ['text with free at offset 4', Buffer.from('the free lunch is over, said the text file')],
  ['an atom smaller than its own header', atom('moov', 4)],
  ['an atom of size 0', atom('mdat', 0)],
  ['an atom larger than the whole body', atom('mdat', BIG + 1)],
  ['a 64-bit size smaller than its header', longAtom('mdat', 8n)],
  ['a 64-bit size larger than the body', longAtom('mdat', BigInt(BIG) + 1n)],
  ['an unknown first atom', atom('abcd', 64)],
  ['a styp larger than the whole body', atom('styp', BIG + 1)],
  ['a moof of size 0', atom('moof', 0)],
  ['AC-3 with the reserved sample rate', Buffer.from([0x0b, 0x77, 0, 0, 0xc0, 0x40])],
  ['AC-3 with a frame size code over 37', Buffer.from([0x0b, 0x77, 0, 0, 0x26, 0x40])],
  ['AC-3 with an unknown bitstream id', Buffer.from([0x0b, 0x77, 0, 0, 0x0c, 0xa0])],
  ['E-AC-3 with the reserved stream type', Buffer.from([0x0b, 0x77, 0xc3, 0xff, 0x3f, 0x80])],
  ['AC-3 cut before its bitstream id', Buffer.from([0x0b, 0x77, 0x1e, 0xf8, 0x4c])],
];

describe('validateMediaClassHead: transport stream, FLV and QuickTime without ftyp', () => {
  it.each(REAL_CONTAINERS)('takes %s, as video and as audio', (_name, head) => {
    for (const mediaClass of CLASSES) {
      expect(validateMediaClassHead(head, mediaClass, BIG)).toEqual({
        valid: true,
        reason: 'magic_bytes_match',
      });
    }
  });

  it.each(LOOK_ALIKES)('refuses %s', (_name, head) => {
    for (const mediaClass of CLASSES) {
      expect(validateMediaClassHead(head, mediaClass, BIG).valid).toBe(false);
    }
  });

  it('does not widen what an upload accepts: the same bytes under a media type are still refused', async () => {
    const labels = [
      'video/mp4',
      'video/quicktime',
      'video/mov',
      'video/webm',
      'video/mpeg',
      'video/x-msvideo',
      'video/x-matroska',
      'audio/mpeg',
      'audio/mp4',
      'audio/aac',
    ];
    for (const [, head] of REAL_CONTAINERS) {
      for (const label of labels) {
        await expect(validateMagicBytes(head, label)).resolves.toMatchObject({ valid: false });
      }
    }
  });

  it('the base64 scan route judges them as application/octet-stream with no signature check', async () => {
    for (const [, head] of REAL_CONTAINERS) {
      await expect(validateMagicBytes(head, 'application/octet-stream')).resolves.toEqual({
        valid: true,
        reason: 'no_signature_check',
      });
    }
  });
});

describe('validateMediaClassHead', () => {
  it('accepts the video containers the upload check knows, as video', () => {
    for (const head of [mp4, webm, mkv]) {
      expect(validateMediaClassHead(head, ScanStreamMediaClass.VIDEO, BIG).valid).toBe(true);
    }
  });

  it('accepts the audio containers the upload check knows, as audio', () => {
    for (const head of [wav, mp3, ogg, webm]) {
      expect(validateMediaClassHead(head, ScanStreamMediaClass.AUDIO, BIG).valid).toBe(true);
    }
  });

  it('refuses a container of the other class, an archive and plain bytes', () => {
    expect(validateMediaClassHead(mp3, ScanStreamMediaClass.VIDEO, BIG)).toEqual({
      valid: false,
      reason: 'mime_magic_mismatch: declared video',
    });
    expect(validateMediaClassHead(wav, ScanStreamMediaClass.VIDEO, BIG).valid).toBe(false);
    expect(validateMediaClassHead(zip, ScanStreamMediaClass.VIDEO, BIG).valid).toBe(false);
    expect(validateMediaClassHead(zip, ScanStreamMediaClass.AUDIO, BIG).valid).toBe(false);
    expect(
      validateMediaClassHead(Buffer.from('hello world'), ScanStreamMediaClass.AUDIO, BIG).valid,
    ).toBe(false);
    expect(validateMediaClassHead(Buffer.alloc(0), ScanStreamMediaClass.VIDEO, BIG).valid).toBe(
      false,
    );
  });
});
