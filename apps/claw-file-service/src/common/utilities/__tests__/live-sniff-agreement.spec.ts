// Every container live-service's own sniff accepts (`liveMediaSniff`) must be accepted by the stream scan's head
// check for each class Live can declare for it: a recording over 15 MB that Live takes and this route refuses
// ends the run. This table is the contract. `tools/__tests__/live-sniff-stream-agree.test.mjs` reads
// live-service's constants and fails when a family or a box type there has no row here.
import { describe, expect, it } from 'vitest';
import { ScanStreamMediaClass } from '../../enums/scan-stream-media-class.enum';
import { validateMagicBytes, validateMediaClassHead } from '../file-validator.utility';

const BIG = 20_000_000;
const BOTH = [ScanStreamMediaClass.VIDEO, ScanStreamMediaClass.AUDIO];
/** Live declares these `audio` whatever the run's mode (`AUDIO_ONLY_CONTAINERS`). */
const SOUND = [ScanStreamMediaClass.AUDIO];

const pad = (bytes: Buffer): Buffer => Buffer.concat([bytes, Buffer.alloc(32)]);
const hex = (value: string): Buffer => pad(Buffer.from(value, 'hex'));
const box = (type: string): Buffer =>
  pad(Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from(type, 'latin1')]));
const ftyp = (brand: string): Buffer =>
  pad(Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from(`ftyp${brand}`, 'latin1')]));
const ebml = (docType: string): Buffer =>
  pad(Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.from(docType)]));
const transportStream = (): Buffer => {
  const out = Buffer.alloc(188 * 8, 0xff);
  for (let packet = 0; packet < 8; packet += 1) {
    Buffer.from([0x47, 0x40, 0x11, 0x10]).copy(out, 188 * packet);
  }
  return out;
};

type Row = {
  family: string;
  variant: string;
  classes: ScanStreamMediaClass[];
  head: Buffer;
};
const row = (
  family: string,
  variant: string,
  classes: ScanStreamMediaClass[],
  head: Buffer,
): Row => ({
  family,
  variant,
  classes,
  head,
});

const BOX_TYPES = ['styp', 'moof', 'moov', 'sidx', 'mdat', 'free', 'skip', 'wide', 'pnot', 'junk'];
const BRANDS = ['isom', 'iso2', 'iso5', 'iso6', 'mp42', 'avc1', 'dash', 'qt  ', 'M4A ', 'M4V '];

const TABLE: Row[] = [
  ...BRANDS.map((brand) => row('ISO_BMFF', `ftyp ${brand}`, BOTH, ftyp(brand))),
  ...BOX_TYPES.map((type) => row('ISO_BMFF', type, BOTH, box(type))),
  row('EBML', 'webm', BOTH, ebml('webm')),
  row('EBML', 'matroska', BOTH, ebml('matroska')),
  row('MPEG_TS', '188-byte packets', BOTH, transportStream()),
  row('FLV', 'audio and video', BOTH, hex('464c5601050000000900000000')),
  row('OGG', 'OggS', SOUND, pad(Buffer.from('OggS'))),
  row('FLAC', 'fLaC', SOUND, pad(Buffer.from('fLaC'))),
  row('WAV', 'RIFF WAVE', SOUND, pad(Buffer.from('RIFF\0\0\0\0WAVE'))),
  row('ID3', 'ID3 tag', SOUND, pad(Buffer.from('ID3'))),
  row('AC3', 'AC-3', BOTH, hex('0b771ef84c40')),
  row('AC3', 'E-AC-3', BOTH, hex('0b7703ff3f80')),
  row('MPEG_AUDIO', 'MPEG-1 layer III', SOUND, hex('fffb9064')),
  row('MPEG_AUDIO', 'MPEG-1 layer III with CRC', SOUND, hex('fffa9064')),
  row('MPEG_AUDIO', 'MPEG-2 layer III', SOUND, hex('fff39064')),
  row('MPEG_AUDIO', 'MPEG-2.5 layer III', SOUND, hex('ffe39064')),
  row('MPEG_AUDIO', 'layer II', SOUND, hex('fffd9064')),
  row('MPEG_AUDIO', 'ADTS MPEG-4', SOUND, hex('fff15080')),
  row('MPEG_AUDIO', 'ADTS MPEG-2', SOUND, hex('fff95080')),
  row('MPEG_AUDIO', 'ADTS with CRC', SOUND, hex('fff05080')),
];

const NOT_SOUND: readonly (readonly [string, Buffer])[] = [
  ['a UTF-16 text file (byte order mark)', pad(Buffer.from('fffe68006900', 'hex'))],
  ['a reserved MPEG version', hex('ffeb9064')],
  ['a reserved MPEG bit rate', hex('fffaf064')],
  ['a reserved MPEG sample rate', hex('fffd9c64')],
  ['a reserved ADTS sample rate', hex('fff07480')],
  ['a JPEG', hex('ffd8ffe0')],
  ['a HEIC picture', ftyp('heic')],
  ['an EBML header that is neither webm nor matroska', ebml('other')],
];

describe("every container live-service's sniff accepts passes the stream route's head check", () => {
  it.each(TABLE.map((entry) => [entry.family, entry.variant, entry] as const))(
    '%s, %s',
    (_family, _variant, entry) => {
      for (const mediaClass of entry.classes) {
        expect({ mediaClass, ...validateMediaClassHead(entry.head, mediaClass, BIG) }).toEqual({
          mediaClass,
          valid: true,
          reason: 'magic_bytes_match',
        });
      }
    },
  );

  it.each(NOT_SOUND)('refuses %s, as video and as audio', (_name, head) => {
    for (const mediaClass of BOTH) {
      expect(validateMediaClassHead(head, mediaClass, BIG).valid).toBe(false);
    }
  });

  it('none of the stream-only acceptances reaches an upload', async () => {
    const streamOnly: readonly (readonly [string, Buffer])[] = [
      ['video/mp4', ftyp('M4A ')],
      ['audio/mp4', ftyp('iso5')],
      ['audio/mp4', ftyp('qt  ')],
      ['audio/webm', ebml('matroska')],
      ['audio/mpeg', hex('fffa9064')],
      ['audio/mpeg', hex('ffe39064')],
      ['audio/aac', hex('fff05080')],
      ...BOX_TYPES.flatMap(
        (type) =>
          [
            ['video/mp4', box(type)],
            ['video/quicktime', box(type)],
          ] as const,
      ),
    ];
    for (const [label, head] of streamOnly) {
      await expect(validateMagicBytes(head, label)).resolves.toMatchObject({ valid: false });
    }
  });
});
