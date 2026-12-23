// The samples were written by ffmpeg, sharp, GNU tar and 7-Zip, never by this package.
import { readFile } from 'node:fs/promises';

import { FileFormat } from '@claw/shared-types';

import { OutputOrigin } from '../output-origin.enum';
import { VerifyCheck } from '../verify-check.enum';
import { verifyOutput } from '../verify-output';
import type { VerifyVerdict } from '../verify.types';

const sample = (name: string): Promise<Buffer> =>
  readFile(new URL(`samples/${name}`, import.meta.url));

const verify = (bytes: Buffer, format: FileFormat): Promise<VerifyVerdict> =>
  verifyOutput(bytes, { format, origin: OutputOrigin.CONVERT });

const reason = (verdict: VerifyVerdict): string =>
  verdict.ok ? 'ok' : String(verdict.errorParams?.['check'] ?? verdict.errorCode);

const video = { width: 64, height: 48 };
const entries = ['docs', 'docs/مرحبا.txt', `${'n'.repeat(120)}.txt`];
const samples: readonly (readonly [string, FileFormat, object])[] = [
  ['a.png', FileFormat.PNG, video],
  ['a.jpg', FileFormat.JPG, video],
  ['a.bmp', FileFormat.BMP, video],
  ['a.tiff', FileFormat.TIFF, { ...video, pages: 1 }],
  ['a.gif', FileFormat.GIF, video],
  ['a.webp', FileFormat.WEBP, video],
  ['anim.webp', FileFormat.WEBP, video],
  ['interlaced.png', FileFormat.PNG, { width: 13, height: 7 }],
  ['palette.png', FileFormat.PNG, { width: 13, height: 7 }],
  ['progressive.jpg', FileFormat.JPG, { width: 13, height: 7 }],
  ['lossless.webp', FileFormat.WEBP, { width: 13, height: 7 }],
  ['tiled.tiff', FileFormat.TIFF, { width: 13, height: 7 }],
  ['a.ico', FileFormat.ICO, { width: 32 }],
  ['a.wav', FileFormat.WAV, { durationMs: 300 }],
  ['a.mp3', FileFormat.MP3, { durationMs: 366 }],
  ['vbr.mp3', FileFormat.MP3, {}],
  ['a.flac', FileFormat.FLAC, { durationMs: 300 }],
  ['a.ogg', FileFormat.OGG, { durationMs: 300 }],
  ['a.opus', FileFormat.OPUS, {}],
  ['a.m4a', FileFormat.M4A, {}],
  ['a.mp4', FileFormat.MP4, { ...video, durationMs: 500 }],
  ['a.mov', FileFormat.MOV, { ...video, durationMs: 500 }],
  ['a.webm', FileFormat.WEBM, video],
  ['a.mkv', FileFormat.MKV, { ...video, durationMs: 500 }],
  ['a.7z', FileFormat.SEVEN_Z, {}],
  ['locked.7z', FileFormat.SEVEN_Z, {}],
  ['a.tar', FileFormat.TAR, { entries }],
  ['gnu.tar', FileFormat.TAR, { entries }],
  ['a.tar.gz', FileFormat.TAR_GZ, { entries }],
];

describe('real files from other programs', () => {
  it.each(samples)('%s opens', async (name, format, facts) => {
    expect(await verify(await sample(name), format)).toMatchObject({
      ok: true,
      facts: { hasVisual: true, ...facts },
    });
  });

  it.each(samples)('%s cut in half is refused', async (name, format) => {
    const bytes = await sample(name);
    expect(reason(await verify(bytes.subarray(0, bytes.length / 2), format))).toBe(
      VerifyCheck.CORRUPT,
    );
  });

  // Tar ends in empty blocks, so losing one byte of those loses nothing.
  it.each(samples.filter(([, format]) => format !== FileFormat.TAR))(
    '%s without its last byte is refused',
    async (name, format) => {
      const bytes = await sample(name);
      expect((await verify(bytes.subarray(0, -1), format)).ok).toBe(false);
    },
  );

  it.each(samples)('plain text named like %s is refused', async (_name, format) => {
    const text = Buffer.from('I am sorry, I cannot make this file for you. '.repeat(20));
    expect(reason(await verify(text, format))).toBe(VerifyCheck.TYPE_MISMATCH);
  });

  it.each([
    ['a.png', FileFormat.PNG],
    ['a.flac', FileFormat.FLAC],
    ['a.ogg', FileFormat.OGG],
    ['a.opus', FileFormat.OPUS],
    ['a.tar.gz', FileFormat.TAR_GZ],
  ])('one changed byte inside %s is refused', async (name, format) => {
    const bytes = await sample(name);
    const at = Math.floor(bytes.length * 0.9);
    bytes.writeUInt8(bytes.readUInt8(at) ^ 0xff, at);
    expect((await verify(bytes, format)).ok).toBe(false);
  });

  it('a file with something hidden behind its end is refused', async () => {
    for (const [name, format] of [
      ['a.jpg', FileFormat.JPG],
      ['a.png', FileFormat.PNG],
      ['a.gif', FileFormat.GIF],
    ] as const) {
      const bytes = Buffer.concat([await sample(name), Buffer.from('<script>x</script>')]);
      expect(reason(await verify(bytes, format)), name).toBe(VerifyCheck.CORRUPT);
    }
  });
});

describe('one kind of media under the name of another', () => {
  it.each([
    ['a.mov', FileFormat.MP4],
    ['a.mp4', FileFormat.MOV],
    ['a.mkv', FileFormat.WEBM],
    ['a.webm', FileFormat.MKV],
    ['a.ogg', FileFormat.OPUS],
  ])('%s is not %s', async (name, format) => {
    expect(reason(await verify(await sample(name), format))).toBe(VerifyCheck.TYPE_MISMATCH);
  });

  it('a video without pictures is empty', async () => {
    expect(reason(await verify(await sample('a.m4a'), FileFormat.MP4))).toBe(VerifyCheck.EMPTY);
  });
});

it('a tar that would unpack past the limits is refused with the number', async () => {
  const { verifyLimitsFrom } = await import('../verify.settings');
  const expected = { format: FileFormat.TAR_GZ, origin: OutputOrigin.CONVERT };
  const limits = { ...verifyLimitsFrom(), maxExpandedBytes: 4096 };
  const verdict = await verifyOutput(await sample('a.tar.gz'), expected, limits);
  expect(verdict).toMatchObject({
    errorCode: 'LIMIT_EXCEEDED',
    errorParams: { limit: 4096, what: 'bytes' },
  });
});
