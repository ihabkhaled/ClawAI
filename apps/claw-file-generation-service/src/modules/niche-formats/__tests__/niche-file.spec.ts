import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';

import { FileErrorCode, FileFormat } from '@claw/shared-types';

import type { NicheResult } from '../types/niche.types';
import { buildNicheFile } from '../utilities/niche-file.utility';
import { defaultNicheSettings } from './support-niche-settings';

async function run(
  input: FileFormat,
  content: string | Buffer,
  output: FileFormat,
  settings: Partial<ReturnType<typeof defaultNicheSettings>> = {},
): Promise<NicheResult> {
  const values = { ...defaultNicheSettings(), ...settings };
  return buildNicheFile({ input, output, bytes: Buffer.from(content as string), values });
}

function outputBytes(result: NicheResult): Buffer {
  if (!result.ok) {
    throw new Error(`${result.errorCode} ${JSON.stringify(result.errorParams)}`);
  }
  return Buffer.from(result.bytes);
}

const outputText = (result: NicheResult): string => outputBytes(result).toString('utf8');

async function zipped(parts: Record<string, string>): Promise<Buffer> {
  const zip = new JSZip();
  for (const [path, content] of Object.entries(parts)) {
    zip.file(path, content);
  }
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

const srt =
  '1\r\n00:00:01,000 --> 00:00:02,500\r\nمرحبا <i>بك</i>\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,000\r\nA & B\r\n';

describe('buildNicheFile', () => {
  it('converts srt to vtt and back without losing a cue', async () => {
    const vtt = outputText(await run(FileFormat.SRT, srt, FileFormat.VTT));
    expect(vtt).toContain('00:00:01.000 --> 00:00:02.500\nمرحبا بك');
    const back = outputText(await run(FileFormat.VTT, vtt, FileFormat.SRT));
    expect(back).toContain('00:00:03,000 --> 00:00:04,000\nA & B');
  });

  it('drops times for text', async () => {
    expect(outputText(await run(FileFormat.SRT, srt, FileFormat.TXT))).toBe('مرحبا بك\nA & B\n');
  });

  it.each([FileFormat.ODT, FileFormat.EPUB, FileFormat.RTF])(
    'reads back the text of a %s it wrote',
    async (format) => {
      const made = await run(FileFormat.MD, 'first line\nsecond  line', format);
      const text = outputText(await run(format, outputBytes(made), FileFormat.TXT));
      expect(text).toContain('first line');
      expect(text).toContain(format === FileFormat.EPUB ? 'second' : 'second  line');
    },
  );

  it('reads a docx and says layout is lost', async () => {
    const docx = await zipped({
      'word/document.xml':
        '<w:document xmlns:w="urn:w"><w:body><w:p><w:r><w:t>Hello</w:t></w:r></w:p>' +
        '<w:p><w:r><w:t>world</w:t></w:r></w:p></w:body></w:document>',
    });
    const result = await run(FileFormat.DOCX, docx, FileFormat.TXT);
    expect(outputText(result)).toBe('Hello\nworld\n');
    expect(result).toMatchObject({ lossNotes: ['layout', 'formatting'] });
  });

  it.each([
    ['not a zip', 'plain', FileErrorCode.SOURCE_CORRUPT],
    ['entities', '<!DOCTYPE a [<!ENTITY x "y">]><a>&x;</a>', FileErrorCode.SOURCE_CORRUPT],
    ['broken xml', '<a><b></a>', FileErrorCode.SOURCE_CORRUPT],
  ])('refuses a docx that is %s', async (name, xml, code) => {
    const bytes =
      name === 'not a zip' ? Buffer.from(xml) : await zipped({ 'word/document.xml': xml });
    expect(await run(FileFormat.DOCX, bytes, FileFormat.TXT)).toMatchObject({
      ok: false,
      errorCode: code,
    });
  });

  it('stops a zip bomb and too many parts', async () => {
    const bomb = await zipped({ 'word/document.xml': `<a>${'x'.repeat(3_000_000)}</a>` });
    const small = { maxUnpackedBytes: 1_048_576 };
    expect(await run(FileFormat.DOCX, bomb, FileFormat.TXT, small)).toMatchObject({
      errorCode: FileErrorCode.LIMIT_EXCEEDED,
      errorParams: { limit: 1_048_576, what: 'bytes' },
    });
    const many = await zipped({ a: '1', b: '2', 'word/document.xml': '<a/>' });
    expect(
      await run(FileFormat.DOCX, many, FileFormat.TXT, { maxArchiveEntries: 2 }),
    ).toMatchObject({ errorParams: { limit: 2, got: 4, what: 'entries' } });
  });

  it('refuses over the size limit with the number, when switched off, and unknown pairs', async () => {
    expect(await run(FileFormat.SRT, srt, FileFormat.VTT, { maxInputBytes: 10 })).toMatchObject({
      errorCode: FileErrorCode.LIMIT_EXCEEDED,
      errorParams: { limit: 10 },
    });
    const off = { subtitlesEnabled: false };
    expect(await run(FileFormat.SRT, srt, FileFormat.TXT, off)).toMatchObject({
      errorCode: FileErrorCode.ENGINE_UNAVAILABLE,
    });
    expect(await run(FileFormat.PDF, 'x', FileFormat.STL)).toMatchObject({
      errorCode: FileErrorCode.UNSUPPORTED_FORMAT,
    });
  });

  it('refuses a spec it cannot read', async () => {
    expect(await run(FileFormat.JSON, '{bad', FileFormat.ICS)).toMatchObject({
      ok: false,
      errorCode: FileErrorCode.CONVERSION_FAILED,
    });
  });
});
