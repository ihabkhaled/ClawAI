import { describe, expect, it } from 'vitest';
import { ScanStreamMediaClass } from '../../enums/scan-stream-media-class.enum';
import { validateMediaClassHead } from '../file-validator.utility';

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

describe('validateMediaClassHead', () => {
  it('accepts the video containers the upload check knows, as video', () => {
    for (const head of [mp4, webm, mkv]) {
      expect(validateMediaClassHead(head, ScanStreamMediaClass.VIDEO).valid).toBe(true);
    }
  });

  it('accepts the audio containers the upload check knows, as audio', () => {
    for (const head of [wav, mp3, ogg, webm]) {
      expect(validateMediaClassHead(head, ScanStreamMediaClass.AUDIO).valid).toBe(true);
    }
  });

  it('refuses a container of the other class, an archive and plain bytes', () => {
    expect(validateMediaClassHead(mp3, ScanStreamMediaClass.VIDEO)).toEqual({
      valid: false,
      reason: 'mime_magic_mismatch: declared video',
    });
    expect(validateMediaClassHead(wav, ScanStreamMediaClass.VIDEO).valid).toBe(false);
    expect(validateMediaClassHead(zip, ScanStreamMediaClass.VIDEO).valid).toBe(false);
    expect(validateMediaClassHead(zip, ScanStreamMediaClass.AUDIO).valid).toBe(false);
    expect(
      validateMediaClassHead(Buffer.from('hello world'), ScanStreamMediaClass.AUDIO).valid,
    ).toBe(false);
    expect(validateMediaClassHead(Buffer.alloc(0), ScanStreamMediaClass.VIDEO).valid).toBe(false);
  });
});
