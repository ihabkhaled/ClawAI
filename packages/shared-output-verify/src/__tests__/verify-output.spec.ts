import { FileErrorCode, FileFormat } from '@claw/shared-types';
import { XMLValidator } from 'fast-xml-parser';

import { OutputOrigin } from '../output-origin.enum';
import { VerifyCheck } from '../verify-check.enum';
import { verifyOutput } from '../verify-output';
import { OUTPUT_VERIFY_SETTINGS, verifyLimitsFrom } from '../verify.settings';
import type { ExpectedOutput, VerifyLimits, VerifyVerdict } from '../verify.types';
import { cjkPdf, docxOf, pdfOf, pptxOf, xlsxParts, xlsxRows, zipOf } from './fixtures';

const writer = (format: FileFormat, more: Partial<ExpectedOutput> = {}): ExpectedOutput => ({
  format,
  origin: OutputOrigin.WRITER,
  ...more,
});

const convert = (format: FileFormat, more: Partial<ExpectedOutput> = {}): ExpectedOutput => ({
  format,
  origin: OutputOrigin.CONVERT,
  ...more,
});

function reason(verdict: VerifyVerdict): string {
  return verdict.ok ? 'ok' : String(verdict.errorParams?.['check'] ?? verdict.errorCode);
}

async function run(
  content: Buffer | string,
  expected: ExpectedOutput,
  limits: Partial<VerifyLimits> = {},
): Promise<string> {
  const bytes = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf-8');
  return reason(await verifyOutput(bytes, expected, { ...verifyLimitsFrom(), ...limits }));
}

const valid: readonly (readonly [FileFormat, () => Promise<Buffer> | Buffer])[] = [
  [FileFormat.TXT, () => Buffer.from('OK')],
  [FileFormat.MD, () => Buffer.from('# مرحبا\n\nنص قصير')],
  [
    FileFormat.HTML,
    () =>
      Buffer.from(
        '<!DOCTYPE html><html><head><title>t</title></head><body><p>你好</p></body></html>',
      ),
  ],
  [FileFormat.CSV, () => Buffer.from('name,age\nAda,36\n')],
  [FileFormat.JSON, () => Buffer.from('[{"a":1}]')],
  [FileFormat.PDF, () => pdfOf('Hello')],
  [FileFormat.DOCX, () => docxOf('Hello')],
  [FileFormat.XLSX, () => zipOf(xlsxParts(xlsxRows(['name'], ['Ada'])))],
  [FileFormat.PPTX, () => pptxOf('Hello')],
  [FileFormat.ZIP, () => zipOf({ 'README.md': 'Hello' })],
];

describe('structure', () => {
  it.each(valid)('accepts a real %s written by another library', async (format, build) => {
    expect(await run(await build(), writer(format))).toBe('ok');
  });

  it.each(valid)('refuses an empty %s', async (format) => {
    expect(await run(Buffer.alloc(0), writer(format))).toBe(VerifyCheck.EMPTY);
  });

  it.each(valid)('refuses a truncated or garbled %s', async (format, build) => {
    const bytes = await build();
    const garbled = new Map<FileFormat, Buffer>([
      [FileFormat.TXT, Buffer.from([0xff, 0xfe, 0x00, 0x01])],
      [FileFormat.MD, Buffer.from([0xff, 0xfe, 0x00, 0x01])],
      [FileFormat.CSV, Buffer.from('a,b\n"never closed,1\n')],
    ]);
    const broken = garbled.get(format) ?? bytes.subarray(0, Math.floor(bytes.length / 2));
    expect(await run(broken, writer(format))).not.toBe('ok');
  });

  it.each([FileFormat.PDF, FileFormat.DOCX, FileFormat.XLSX, FileFormat.PPTX, FileFormat.ZIP])(
    'refuses plain text renamed to %s',
    async (format) => {
      expect(await run('this is only a sentence, not a file of that type', writer(format))).toBe(
        VerifyCheck.TYPE_MISMATCH,
      );
    },
  );

  it.each([FileFormat.TXT, FileFormat.CSV, FileFormat.HTML])(
    'refuses a PDF renamed to %s',
    async (format) => {
      expect(await run(await pdfOf('x'), writer(format))).toBe(VerifyCheck.TYPE_MISMATCH);
    },
  );

  it('refuses one Office type under another name', async () => {
    expect(await run(await docxOf('a'), writer(FileFormat.XLSX))).toBe(VerifyCheck.TYPE_MISMATCH);
  });

  it('refuses an Office file with a broken or DOCTYPE XML part', async () => {
    const broken = xlsxParts('<row><c>');
    expect(await run(await zipOf(broken), writer(FileFormat.XLSX))).toBe(VerifyCheck.CORRUPT);
    const entity = xlsxParts(xlsxRows(['a'], ['b']));
    entity['xl/workbook.xml'] = '<!DOCTYPE x [<!ENTITY a "b">]><workbook>&a;</workbook>';
    expect(await run(await zipOf(entity), writer(FileFormat.XLSX))).toBe(VerifyCheck.CORRUPT);
  });

  it('refuses blank documents', async () => {
    expect(await run(await docxOf(''), writer(FileFormat.DOCX))).toBe(VerifyCheck.EMPTY);
    expect(await run(await pdfOf(''), writer(FileFormat.PDF))).toBe(VerifyCheck.EMPTY);
    expect(await run(await zipOf(xlsxParts('')), writer(FileFormat.XLSX))).toBe(VerifyCheck.EMPTY);
    expect(await run('   \n ', writer(FileFormat.TXT))).toBe(VerifyCheck.EMPTY);
    // Only zero-width and direction marks: nothing a person sees.
    expect(await run('\u200B\u200F\uFEFF', writer(FileFormat.TXT))).toBe(VerifyCheck.EMPTY);
    expect(await run(await docxOf('\u200B\u2060'), writer(FileFormat.DOCX))).toBe(
      VerifyCheck.EMPTY,
    );
    expect(await run('<html><body></body></html>', writer(FileFormat.HTML))).toBe(
      VerifyCheck.EMPTY,
    );
  });

  it('refuses a PDF that holds only the page number our renderer prints', async () => {
    expect(await run(await pdfOf('1'), writer(FileFormat.PDF))).toBe(VerifyCheck.EMPTY);
    expect(await run(await pdfOf('1'), convert(FileFormat.PDF))).toBe('ok');
  });

  it('reads text in a CJK font that is named but not embedded', async () => {
    const verdict = await verifyOutput(cjkPdf('4F60597D'), convert(FileFormat.PDF));
    expect(verdict).toMatchObject({ ok: true, facts: { text: '你好', pages: 1 } });
    const source = { text: '你好', pageCount: 1 };
    expect(await run(cjkPdf('4F60597D'), convert(FileFormat.PDF, { source }))).toBe('ok');
  });

  it('accepts a page whose glyphs show but cannot be read back as text', async () => {
    // pdf.js paints U+00AD and leaves it out of the text.
    const verdict = await verifyOutput(cjkPdf('00AD00AD'), convert(FileFormat.PDF));
    expect(verdict).toMatchObject({ ok: true, facts: { text: '', hasVisual: true } });
  });

  it('refuses a page that shows only blanks, or text in an encoding that does not exist', async () => {
    expect(await run(cjkPdf('00200020'), convert(FileFormat.PDF))).toBe(VerifyCheck.EMPTY);
    expect(await run(cjkPdf('4F60', '..#2F..#2Fpackage'), convert(FileFormat.PDF))).toBe(
      VerifyCheck.EMPTY,
    );
  });

  it('refuses a format it cannot verify', async () => {
    expect(await run('any bytes', writer(FileFormat.DOC))).toBe(FileErrorCode.UNSUPPORTED_FORMAT);
  });
});

describe('hostile archives', () => {
  it.each(['../evil.txt', '/etc/passwd', 'a\\..\\b', 'C:/x'])(
    'refuses the path %s',
    async (name) => {
      expect(await run(await zipOf({ [name]: 'x' }), writer(FileFormat.ZIP))).toBe(
        VerifyCheck.UNSAFE_PATH,
      );
    },
  );

  it('refuses a flipped byte (CRC)', async () => {
    const bytes = await zipOf({ 'a.txt': 'hello hello' }, 'STORE');
    bytes[bytes.indexOf('hello')] = 0x4a;
    expect(await run(bytes, writer(FileFormat.ZIP))).toBe(VerifyCheck.CORRUPT);
  });

  it('refuses an entry that lies about its size', async () => {
    const bytes = await zipOf({ 'a.txt': 'a'.repeat(5_000) });
    bytes.writeUInt32LE(10, bytes.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])) + 24);
    expect(await run(bytes, writer(FileFormat.ZIP))).toBe(VerifyCheck.CORRUPT);
  });

  it('refuses an encrypted entry', async () => {
    const bytes = await zipOf({ 'a.txt': 'x' });
    bytes.writeUInt16LE(1, bytes.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])) + 8);
    expect(await run(bytes, writer(FileFormat.ZIP))).toBe(VerifyCheck.PROTECTED);
  });

  it('applies the entry, size and ratio limits', async () => {
    const two = await zipOf({ a: '1', b: '2' });
    const bomb = await zipOf({ a: '0'.repeat(2 * 1_048_576) });
    const zip = writer(FileFormat.ZIP);
    expect(await run(two, zip, { maxArchiveEntries: 1 })).toBe(FileErrorCode.LIMIT_EXCEEDED);
    expect(await run(bomb, zip, { maxExpandedBytes: 1_000 })).toBe(FileErrorCode.LIMIT_EXCEEDED);
    expect(await run(bomb, zip)).toBe(FileErrorCode.LIMIT_EXCEEDED);
  });

  it('refuses a zip of empty files', async () => {
    expect(await run(await zipOf({ a: '' }), writer(FileFormat.ZIP))).toBe(VerifyCheck.EMPTY);
  });
});

describe('limits and failing closed', () => {
  it('applies the byte and page limits', async () => {
    expect(await run('abcdef', writer(FileFormat.TXT), { maxBytes: 3 })).toBe(
      FileErrorCode.LIMIT_EXCEEDED,
    );
    expect(await run(await pdfOf('a', 'b'), writer(FileFormat.PDF), { maxPages: 1 })).toBe(
      FileErrorCode.LIMIT_EXCEEDED,
    );
  });

  it('names bytes as the unit of a size, and only of a size', async () => {
    const paramsOf = async (bytes: Buffer, format: FileFormat, limits: Partial<VerifyLimits>) => {
      const verdict = await verifyOutput(bytes, writer(format), {
        ...verifyLimitsFrom(),
        ...limits,
      });
      return verdict.ok ? undefined : verdict.errorParams;
    };
    const page = '<html lang="en"><body><p>Some words</p></body></html>';
    const two = await zipOf({ a: '1', b: '22' });

    expect(await paramsOf(Buffer.from('abcdef'), FileFormat.TXT, { maxBytes: 3 })).toEqual({
      limit: 3,
      got: 6,
      what: 'bytes',
    });
    expect(await paramsOf(two, FileFormat.ZIP, { maxExpandedBytes: 2 })).toEqual({
      limit: 2,
      got: 3,
      what: 'bytes',
    });
    for (const [format, text] of [
      [FileFormat.XML, '<a><b>words</b></a>'],
      [FileFormat.SVG, '<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>'],
    ] as const) {
      expect(await paramsOf(Buffer.from(text), format, { maxXmlPartBytes: 4 })).toEqual({
        limit: 4,
        got: text.length,
        what: 'bytes',
      });
    }
    expect(await paramsOf(two, FileFormat.ZIP, { maxArchiveEntries: 1 })).toEqual({
      limit: 1,
      got: 2,
    });
  });

  it('times out instead of hanging', async () => {
    const verdict = await verifyOutput(
      Buffer.from('x'),
      writer(FileFormat.TXT),
      { ...verifyLimitsFrom(), timeoutMs: 10 },
      { [FileFormat.TXT]: () => new Promise<never>(vi.fn()) },
    );
    expect(reason(verdict)).toBe(FileErrorCode.TIMEOUT);
  });

  it('treats a crashing verifier as not ok', async () => {
    const verdict = await verifyOutput(
      Buffer.from('x'),
      writer(FileFormat.TXT),
      verifyLimitsFrom(),
      {
        [FileFormat.TXT]: () => Promise.reject(new RangeError('boom')),
      },
    );
    expect(reason(verdict)).toBe(VerifyCheck.CORRUPT);
  });

  it('reads its limits from settings, defaults first', () => {
    expect(verifyLimitsFrom().timeoutMs).toBe(OUTPUT_VERIFY_SETTINGS.timeoutMs.default);
    const custom = verifyLimitsFrom(<TValue>(definition: { key: string; default: TValue }) =>
      definition.key === 'output.verify.max_pages' ? (7 as TValue) : definition.default,
    );
    expect(custom.maxPages).toBe(7);
  });
});

describe('a large file does not freeze its host', () => {
  /** Turns of the event loop taken while the file is checked: a frozen host takes none. */
  async function turnsDuring(bytes: Buffer, expected: ExpectedOutput): Promise<[string, number]> {
    let turns = 0;
    let pending: NodeJS.Immediate | undefined;
    const turn = (): void => {
      turns += 1;
      pending = setImmediate(turn);
    };
    pending = setImmediate(turn);
    const outcome = reason(await verifyOutput(bytes, expected));
    clearImmediate(pending);
    return [outcome, turns];
  }

  const words = 'سطر with 12 words, 你好 and more\n'.repeat(60_000);

  it('counts text in slices', async () => {
    const expected = convert(FileFormat.TXT, { source: { text: words } });
    const [outcome, turns] = await turnsDuring(Buffer.from(words), expected);
    expect(outcome).toBe('ok');
    expect(turns).toBeGreaterThan(20);
  });

  it('parses a table in slices and reads it as before', async () => {
    const row = '"a ""quoted"" cell\nover two lines",سطر,3\n';
    const [outcome, turns] = await turnsDuring(
      Buffer.from(`\uFEFF${row.repeat(40_000)}`),
      convert(FileFormat.CSV, { source: { rowCount: 40_000, columnCount: 3 } }),
    );
    expect(outcome).toBe('ok');
    expect(turns).toBeGreaterThan(20);
  });

  it('checks the parts of an Office file one turn at a time', async () => {
    const parts = xlsxParts(xlsxRows(['name'], ['Ada']));
    for (let part = 0; part < 40; part += 1) {
      parts[`xl/extra${String(part)}.xml`] = '<a>x</a>';
    }
    const zipped = await zipOf(parts, 'STORE');
    const before = vi.spyOn(XMLValidator, 'validate');
    const seen: number[] = [];
    let turns = 0;
    before.mockImplementation(() => {
      seen.push(turns);
      return true;
    });
    const turn = (): void => {
      turns += 1;
      if (turns < 10_000) {
        setImmediate(turn);
      }
    };
    setImmediate(turn);
    expect(await run(zipped, writer(FileFormat.XLSX))).toBe('ok');
    before.mockRestore();
    expect(new Set(seen).size).toBe(seen.length);
  });

  it('stops counting when the time is up', async () => {
    const started = performance.now();
    const expected = convert(FileFormat.TXT, { source: { text: words.repeat(4) } });
    expect(await run(words.repeat(4), expected, { timeoutMs: 20 })).toBe(FileErrorCode.TIMEOUT);
    expect(performance.now() - started).toBeLessThan(5_000);
  });
});

describe('substance', () => {
  it.each([
    ['pdf', 'CANNOT: policy'],
    ['صغرها', '**CANNOT: no_source**'],
    ['把它做成文件', '# Report\nCANNOT: unsupported'],
  ])('names a refusal for "%s"', async (requestText, content) => {
    expect(await run(content, writer(FileFormat.TXT, { requestText }))).toBe(VerifyCheck.REFUSED);
  });

  it('names a refusal inside every shape the writer path produces', async () => {
    expect(await run('{"content":"CANNOT: policy"}', writer(FileFormat.JSON))).toBe(
      VerifyCheck.REFUSED,
    );
    expect(await run('CANNOT: policy\n', writer(FileFormat.CSV))).toBe(VerifyCheck.REFUSED);
    expect(await run(await docxOf('CANNOT: policy'), writer(FileFormat.DOCX))).toBe(
      VerifyCheck.REFUSED,
    );
  });

  it('refuses leaked reasoning, truncation, wrappers and header-only tables', async () => {
    expect(await run('<think>hmm</think>', writer(FileFormat.TXT))).toBe(VerifyCheck.REASONING);
    expect(await run('half', writer(FileFormat.TXT, { finishReason: 'length' }))).toBe(
      VerifyCheck.TRUNCATED,
    );
    expect(await run('{"content":"Sorry"}', writer(FileFormat.JSON))).toBe(VerifyCheck.WRAPPER);
    expect(await run('{}', writer(FileFormat.JSON))).toBe(VerifyCheck.EMPTY);
    expect(await run('Sorry I cannot\n', writer(FileFormat.CSV))).toBe(VerifyCheck.EMPTY);
    expect(await run('a,b\n1\n', writer(FileFormat.CSV))).toBe(VerifyCheck.CORRUPT);
  });

  it('refuses an echo of the request but not a short wanted text', async () => {
    const asked = (requestText: string, userSuppliedText = false): ExpectedOutput =>
      writer(FileFormat.TXT, { requestText, userSuppliedText });
    expect(await run('PDF  please', asked('pdf please'))).toBe(VerifyCheck.ECHO);
    expect(await run('make me a report about cats', asked('make me a report about cats'))).toBe(
      VerifyCheck.ECHO,
    );
    expect(await run('OK', asked('a text file containing OK'))).toBe('ok');
    expect(await run('buy milk', asked('buy milk', true))).toBe('ok');
    expect(await run('PDF please', asked('pdf please'), { echoCheckEnabled: false })).toBe('ok');
  });

  it('refuses an echo in a deck that repeats its title on every slide', async () => {
    const request = 'write me a report about the quarterly sales';
    const deck = await pptxOf('Document', 'Document', request);
    const asked = writer(FileFormat.PPTX, { requestText: request });
    expect(await run(deck, asked)).toBe(VerifyCheck.ECHO);
  });

  it.each(['Dear [insert name],', 'Hello {{ name }}', 'Lorem ipsum dolor sit amet'])(
    'refuses the placeholder %s unless a template was asked for',
    async (content) => {
      const asked = (requestText: string): ExpectedOutput =>
        writer(FileFormat.TXT, { requestText });
      expect(await run(content, asked('letter pls'))).toBe(VerifyCheck.PLACEHOLDER);
      for (const request of ['letter template', 'قالب خطاب', '信件模板', 'Vorlage', 'шаблон']) {
        expect(await run(content, asked(request))).toBe('ok');
      }
      expect(await run(content, asked('x'), { placeholderCheckEnabled: false })).toBe('ok');
    },
  );

  it('leaves code blocks and converted files alone', async () => {
    expect(await run('```vue\n{{ name }}\n```', writer(FileFormat.MD))).toBe('ok');
    expect(await run('CANNOT: x {{ a }}', convert(FileFormat.TXT))).toBe('ok');
    expect(await run('{"content":"x"}', convert(FileFormat.JSON))).toBe('ok');
  });
});

describe('fidelity', () => {
  it('fails a shortfall against asked counts', async () => {
    const two = writer(FileFormat.PPTX, { counts: { slides: 3 } });
    expect(await run(await pptxOf('a', 'b'), two)).toBe(VerifyCheck.INCOMPLETE);
    const rows = writer(FileFormat.CSV, { counts: { rows: 3 } });
    expect(await run('h\n1\n', rows)).toBe(VerifyCheck.INCOMPLETE);
  });

  it.each([
    [FileFormat.DOCX, () => docxOf('a report'), { pages: 2, rows: 5 }],
    [FileFormat.PDF, () => pdfOf('a', 'b'), { rows: 5, slides: 2, pages: 2 }],
    [FileFormat.MD, () => Buffer.from('# a'), { pages: 2 }],
    [FileFormat.JSON, () => Buffer.from('{"a":1}'), { rows: 5 }],
  ])('does not fail a good %s for a count it cannot measure', async (format, build, counts) => {
    expect(await run(await build(), writer(format, { counts }))).toBe('ok');
  });

  it('still fails a shortfall it can measure next to one it cannot', async () => {
    const asked = writer(FileFormat.PDF, { counts: { rows: 5, pages: 3 } });
    expect(await run(await pdfOf('a', 'b'), asked)).toBe(VerifyCheck.INCOMPLETE);
  });

  it('compares rows and columns of a conversion', async () => {
    const source = { rowCount: 3, columnCount: 2 };
    const sheet = await zipOf(xlsxParts(xlsxRows(['a', 'b'], ['1', '2'], ['3', '4'])));
    expect(await run(sheet, convert(FileFormat.XLSX, { source }))).toBe('ok');
    expect(await run('a,b\n1,2\n', convert(FileFormat.CSV, { source }))).toBe(VerifyCheck.FIDELITY);
  });

  it('compares pages, entries and text', async () => {
    const pages = convert(FileFormat.PDF, { source: { pageCount: 2 } });
    expect(await run(await pdfOf('a'), pages)).toBe(VerifyCheck.FIDELITY);
    const entries = convert(FileFormat.ZIP, { source: { entryNames: ['a', 'b'] } });
    expect(await run(await zipOf({ a: '1' }), entries)).toBe(VerifyCheck.FIDELITY);
    const text = convert(FileFormat.DOCX, { source: { text: 'the quick brown fox 123' } });
    expect(await run(await docxOf('the quick brown fox 123'), text)).toBe('ok');
    expect(await run(await docxOf('the quick'), text)).toBe(VerifyCheck.FIDELITY);
  });
});
