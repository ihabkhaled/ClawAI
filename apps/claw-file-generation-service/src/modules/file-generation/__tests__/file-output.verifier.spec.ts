import JSZip from 'jszip';

import { type FileFormat, type FileGenerationKind } from '../../../generated/prisma';
import { convertToDocx } from '../adapters/docx.adapter';
import { convertToXlsx } from '../adapters/xlsx.adapter';
import { SharedFileOutputVerifier } from '../services/file-output.verifier';
import { FileGenerationSettings } from '../services/file-generation-settings';

async function verify(
  format: FileFormat,
  buffer: Buffer,
  {
    provider = 'EXPORT',
    kind = 'DOCUMENT',
    prompt = '',
    values = {},
  }: {
    provider?: string;
    kind?: FileGenerationKind;
    prompt?: string;
    values?: Record<string, unknown>;
  } = {},
) {
  const reader = {
    get: ({ key, default: seeded }: { key: string; default: unknown }) => values[key] ?? seeded,
  };
  return new SharedFileOutputVerifier(new FileGenerationSettings(reader as never)).verify({
    buffer,
    format,
    kind,
    prompt,
    provider,
  });
}

async function zip(name: string): Promise<Buffer> {
  const archive = new JSZip();
  archive.file(name, 'x');
  return archive.generateAsync({ type: 'nodebuffer' });
}

describe('SharedFileOutputVerifier', () => {
  it.each([
    ['PDF', Buffer.from('%PDF-1.7\ntruncated'), false],
    ['DOCX', Buffer.from('plain text renamed'), false],
    ['ZIP', Buffer.from('PK\u0003\u0004broken'), false],
    ['JSON', Buffer.from('{"a":'), false],
    ['JSON', Buffer.from('[1]'), true],
    ['CSV', Buffer.from('\uFEFF  \r\n'), false],
    ['TXT', Buffer.from('صغرها'), true],
  ] as const)('%s %s -> %s', async (format, buffer, expected) => {
    expect((await verify(format, buffer)).ok).toBe(expected);
  });

  it('wants the main part of an Office file', async () => {
    const docx = await convertToDocx('# Plan\n\nWords.');
    const xlsx = await convertToXlsx('| a | b |\n|---|---|\n| 1 | 2 |');

    expect((await verify('DOCX', docx)).ok).toBe(true);
    expect((await verify('XLSX', xlsx)).ok).toBe(true);
    expect((await verify('XLSX', docx)).ok).toBe(false);
    expect((await verify('DOCX', await zip('word/other.xml'))).ok).toBe(false);
    expect((await verify('ZIP', await zip('a.txt'))).ok).toBe(true);
  });

  it('judges what a model wrote as an answer, and leaves text the user already had alone', async () => {
    const blank = Buffer.from('Dear [Insert name here],\n\nThank you for coming.');

    expect(await verify('TXT', blank, { provider: 'GEMINI' })).toMatchObject({
      ok: false,
      code: 'VERIFY_FAILED',
    });
    expect((await verify('TXT', blank, { provider: 'EXPORT' })).ok).toBe(true);
    expect((await verify('TXT', blank, { provider: 'CLAW' })).ok).toBe(true);
    expect((await verify('TXT', blank, { provider: 'GEMINI', kind: 'TRANSLATION' })).ok).toBe(true);
  });

  it('follows the live limits', async () => {
    const verdict = await verify('TXT', Buffer.from('ten bytes!'), {
      values: { 'output.verify.max_bytes': 5 },
    });

    expect(verdict).toMatchObject({ ok: false, code: 'LIMIT_EXCEEDED', params: { limit: 5 } });
  });

  it('leaves a format its own builder reopens to that builder', async () => {
    expect((await verify('STL', Buffer.from('solid'), { kind: 'NICHE' })).ok).toBe(true);
  });
});
