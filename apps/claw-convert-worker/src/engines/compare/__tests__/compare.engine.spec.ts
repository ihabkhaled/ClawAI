import { readFile, writeFile } from 'node:fs/promises';
import { crc32 } from 'node:zlib';

import {
  FileEngineId,
  FileErrorCode,
  FileFormat,
  type FileJobResult,
  FileLossNote,
  FileOpType,
} from '@claw/shared-types';
import { Document, Packer, Paragraph } from 'docx';
import readXlsxFile from 'read-excel-file/node';
import writeXlsxFile from 'write-excel-file/node';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ZipFile } from 'yazl';

import { ToolStatus } from '../../../core/enums/tool-status.enum';
import { runTool } from '../../../core/process/run-tool.utility';
import { testJob } from '../../../core/testing/job.fixture';
import { rawZip } from '../../archive/__tests__/fixtures';
import { COMPARE_TRANSLATIONS } from '../compare-translations';
import { REPORT_FORMATS } from '../compare.constants';
import { createCompareEngine, defaultCompareSettings } from '../compare.engine';
import { compareEngine } from '../index';
import { readParts } from '../read-office.utility';

vi.mock('../../../core/process/run-tool.utility', () => ({ runTool: vi.fn() }));

type Input = { format: FileFormat; content: Buffer | string };

type Report = {
  identical: boolean;
  notes: string[];
  differences: { kind: string; place: Record<string, unknown>; before?: string; after?: string }[];
};

const disposers: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const dispose of disposers.splice(0)) {
    await dispose();
  }
});

async function run(
  inputs: Input[],
  output: FileFormat = FileFormat.JSON,
  options: { engine?: ReturnType<typeof createCompareEngine>; locale?: string } = {},
): Promise<{ result: FileJobResult; text: string; json: () => Report; bytes: Buffer }> {
  const { job, dispose } = await testJob({
    engine: FileEngineId.COMPARE,
    inputs,
    outputFormat: output,
    ops: [{ type: FileOpType.COMPARE }],
  });
  disposers.push(dispose);
  const engine = options.engine ?? compareEngine;
  const result = await engine.run({ ...job, ...(options.locale && { locale: options.locale }) });
  const bytes = result.ok ? await readFile(result.outputs[0].path) : Buffer.alloc(0);
  const text = bytes.toString('utf8');
  return { result, text, bytes, json: () => JSON.parse(text) as Report };
}

const txt = (content: string): Input => ({ format: FileFormat.TXT, content });
const csv = (content: string): Input => ({ format: FileFormat.CSV, content });
const json = (value: unknown): Input => ({
  format: FileFormat.JSON,
  content: JSON.stringify(value),
});

async function zipOf(entries: Record<string, string>): Promise<Buffer> {
  const zip = new ZipFile();
  for (const [name, content] of Object.entries(entries)) {
    zip.addBuffer(Buffer.from(content), name);
  }
  zip.end();
  const chunks: Buffer[] = [];
  for await (const chunk of zip.outputStream) {
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

async function docx(lines: string[]): Promise<Input> {
  const children = lines.map((line) => new Paragraph(line));
  const document = new Document({ sections: [{ children }] });
  return { format: FileFormat.DOCX, content: await Packer.toBuffer(document) };
}

async function xlsx(rows: string[][]): Promise<Input> {
  const data = rows.map((row) => row.map((value) => ({ type: String, value })));
  const bytes = await writeXlsxFile([{ data, sheet: 'S' }] as Parameters<
    typeof writeXlsxFile
  >[0]).toBuffer();
  return { format: FileFormat.XLSX, content: bytes };
}

describe('text', () => {
  it('lists changed and added lines', async () => {
    const report = (await run([txt('a\nb\nc\nd\n'), txt('a\nB\nc\nd\ne\n')])).json();
    expect(report.differences).toEqual([
      { kind: 'changed', place: { line: 2, secondLine: 2 }, before: 'b', after: 'B' },
      { kind: 'added', place: { secondLine: 5 }, after: 'e' },
    ]);
  });

  it('says identical, and what it ignored, when only line endings differ', async () => {
    const report = (await run([txt('a \r\nb\r\n'), txt('a\nb')])).json();
    expect(report.identical).toBe(true);
    expect(report.notes).toContain('whitespace');
  });

  it('gives the same bytes for the same files', async () => {
    const files = [txt('one\ntwo'), txt('one\nthree')];
    const first = await run(files, FileFormat.HTML);
    expect((await run(files, FileFormat.HTML)).text).toBe(first.text);
  });
});

describe('tables', () => {
  it('matches rows by a key column whatever their order', async () => {
    const report = (
      await run([
        csv('id,name,price\n1,ant,5\n2,bee,6\n3,cat,7'),
        csv('id,name,price\n3,cat,7\n1,ant,9\n4,dog,8'),
      ])
    ).json();
    expect(report.notes).toContain('rows_reordered');
    expect(report.differences).toEqual([
      {
        kind: 'changed',
        place: { key: 'id = 1', row: 1, secondRow: 2, column: 'price' },
        before: '5',
        after: '9',
      },
      { kind: 'removed', place: { key: 'id = 2', row: 2 }, before: 'id: 2 | name: bee | price: 6' },
      {
        kind: 'added',
        place: { key: 'id = 4', secondRow: 3 },
        after: 'id: 4 | name: dog | price: 8',
      },
    ]);
  });

  it('falls back to row order without a key, and reports columns', async () => {
    const report = (await run([csv('a,b\nx,1\nx,1'), csv('a,c\nx,1\ny,1')])).json();
    expect(report.differences.map((item) => [item.kind, item.place])).toEqual([
      ['removed', { column: 'b' }],
      ['added', { column: 'c' }],
      ['changed', { row: 2, secondRow: 2, column: 'a' }],
    ]);
  });

  it('compares a spreadsheet with a CSV', async () => {
    const sheet = await xlsx([
      ['id', 'v'],
      ['1', 'a'],
    ]);
    const { result, json: report } = await run([sheet, csv('id,v\n1,b')]);
    expect(report().differences).toHaveLength(1);
    expect(result.ok && result.lossNotes).toEqual([FileLossNote.FORMATTING]);
  });

  it('compares a JSON list with a CSV as tables', async () => {
    const report = (await run([json([{ id: 1, v: 'a' }]), csv('id,v\n1,a')])).json();
    expect(report.identical).toBe(true);
  });
});

describe('trees', () => {
  it('reports each difference by path and ignores key order', async () => {
    const report = (
      await run([json({ a: 1, b: { c: [1, 2] }, d: 'x' }), json({ b: { c: [1, 3] }, a: '1' })])
    ).json();
    expect(report.differences).toEqual([
      { kind: 'changed', place: { path: '$.a' }, before: '1', after: '"1"' },
      { kind: 'changed', place: { path: '$.b.c[1]' }, before: '2', after: '3' },
      { kind: 'removed', place: { path: '$.d' }, before: '"x"' },
    ]);
  });

  it('matches YAML with JSON', async () => {
    const yaml = { format: FileFormat.YAML, content: 'b: 2\na: 1\n' };
    expect((await run([yaml, json({ a: 1, b: 2 })])).json().identical).toBe(true);
  });
});

describe('documents', () => {
  it('compares the text of two DOCX files', async () => {
    const files = [await docx(['Title', 'Price 10']), await docx(['Title', 'Price 12'])];
    const { result, json: report } = await run(files);
    expect(report().differences).toEqual([
      { kind: 'changed', place: { line: 2, secondLine: 2 }, before: 'Price 10', after: 'Price 12' },
    ]);
    expect(report().notes).toContain('text_only');
    expect(result.ok && result.lossNotes).toEqual([FileLossNote.FORMATTING]);
  });

  it('reads slides in deck order', async () => {
    const slide = (text: string): string =>
      `<p:sld xmlns:p="p" xmlns:a="a"><a:p><a:r><a:t>${text}</a:t></a:r></a:p></p:sld>`;
    const deck = async (order: string[]): Promise<Input> => {
      const ids = order.map((id) => `<p:sldId id="256" r:id="${id}"/>`).join('');
      const content = await zipOf({
        'ppt/presentation.xml': `<p:presentation xmlns:p="p" xmlns:r="r">${ids}</p:presentation>`,
        'ppt/_rels/presentation.xml.rels':
          '<Relationships><Relationship Id="r1" Target="slides/slide1.xml"/><Relationship Id="r2" Target="slides/slide2.xml"/></Relationships>',
        'ppt/slides/slide1.xml': slide('one'),
        'ppt/slides/slide2.xml': slide('two'),
      });
      return { format: FileFormat.PPTX, content };
    };
    const report = (await run([await deck(['r1', 'r2']), await deck(['r2', 'r1'])])).json();
    expect(report.identical).toBe(false);
  });

  it('reads PDF text by page and refuses a scan', async () => {
    const pages = ['Hello\n\fTotal 1\n\f', 'Hello\n\fTotal 2\n\f', '\f', '\f'];
    vi.mocked(runTool).mockImplementation(async (tool, args) => {
      const done = { status: ToolStatus.OK, exitCode: 0, stderr: '' };
      if (tool === 'pdfinfo') {
        return { ...done, stdout: Buffer.from('Pages:          2\n') };
      }
      await writeFile(args.at(-1) ?? '', pages.shift() ?? '');
      return { ...done, stdout: Buffer.alloc(0) };
    });
    const file = { format: FileFormat.PDF, content: '%PDF-1.7 stub' };
    expect((await run([file, file])).json().differences).toEqual([
      {
        kind: 'changed',
        place: { page: 2, line: 1, secondLine: 1 },
        before: 'Total 1',
        after: 'Total 2',
      },
    ]);
    expect((await run([file, file])).result).toMatchObject({
      ok: false,
      errorCode: FileErrorCode.UNSUPPORTED_SOURCE,
    });
  });
});

describe('report formats', () => {
  const hostile = [txt('ok'), txt('=cmd|calc <script>alert(1)</script> | **x** \u0007')];

  it.each([...REPORT_FORMATS])('writes a %s report that reopens', async (format) => {
    const { result, bytes } = await run(hostile, format);
    expect(result).toMatchObject({ ok: true });
    expect(bytes.length).toBeGreaterThan(0);
  });

  it('never leaves markup or formulas live', async () => {
    expect((await run(hostile, FileFormat.HTML)).text).not.toContain('<script>');
    expect((await run(hostile, FileFormat.MD)).text).not.toContain('<script>');
    expect((await run(hostile, FileFormat.CSV)).text).toContain(`"'=cmd|calc`);
    const sheet = await readXlsxFile((await run(hostile, FileFormat.XLSX)).bytes);
    expect(sheet[0]?.data).toHaveLength(2);
  });

  it('defuses a formula behind a full-width sign or a hidden mark', async () => {
    const { text } = await run(
      [txt('a'), txt('a\n\uFF1DHYPERLINK("x")\n\u200B=1+1')],
      FileFormat.CSV,
    );
    expect(text).toContain(`"'\uFF1DHYPERLINK`);
    expect(text).toContain(`"'\u200B=1+1"`);
  });

  it('writes in the asked language, right to left for Arabic', async () => {
    const { text } = await run([txt('a'), txt('a')], FileFormat.HTML, { locale: 'ar-EG' });
    expect(text).toContain('dir="rtl"');
    expect(text).toContain('لا توجد اختلافات');
  });

  it('has every text in all 13 languages', () => {
    const languages = [
      'ar',
      'de',
      'en',
      'es',
      'fa',
      'fr',
      'hi',
      'it',
      'ja',
      'pt',
      'ru',
      'th',
      'zh',
    ];
    expect([...COMPARE_TRANSLATIONS.keys()].sort()).toEqual(languages);
    for (const entry of COMPARE_TRANSLATIONS.values()) {
      const all = [entry.words, entry.notes, entry.reasons, entry.settings].flatMap((group) =>
        Object.values(group),
      );
      expect(all).toHaveLength(30);
      expect(all).not.toContain('');
    }
  });
});

describe('refusals', () => {
  it('needs exactly two files', async () => {
    for (const files of [[txt('a')], [txt('a'), txt('b'), txt('c')]]) {
      expect((await run(files)).result).toMatchObject({
        ok: false,
        errorCode: FileErrorCode.SOURCE_MISSING,
      });
    }
  });

  it('refuses, never cuts, past the difference limit', async () => {
    const engine = createCompareEngine({ ...defaultCompareSettings(), maxDifferences: 2 });
    const { result } = await run([txt('a\nb\nc'), txt('x\ny\nz')], FileFormat.TXT, { engine });
    expect(result).toMatchObject({ ok: false, errorCode: FileErrorCode.LIMIT_EXCEEDED });
  });

  it('is off when switched off', async () => {
    const engine = createCompareEngine({ ...defaultCompareSettings(), enabled: false });
    const { result } = await run([txt('a'), txt('b')], FileFormat.TXT, { engine });
    expect(result).toMatchObject({ errorCode: FileErrorCode.ENGINE_UNAVAILABLE });
  });

  it('does not take unsupported pairs', () => {
    const op = { type: FileOpType.COMPARE } as const;
    expect(compareEngine.supports(FileFormat.PNG, op, FileFormat.TXT)).toBe(false);
    expect(compareEngine.supports(FileFormat.TXT, op, FileFormat.PDF)).toBe(false);
    expect(compareEngine.supports(FileFormat.TXT, null, FileFormat.TXT)).toBe(false);
  });

  it.each([
    ['a truncated DOCX', { format: FileFormat.DOCX, content: 'PK\u0003\u0004junk' }],
    ['binary named txt', { format: FileFormat.TXT, content: Buffer.from([0, 1, 2, 0]) }],
    ['broken JSON', { format: FileFormat.JSON, content: '{"a":' }],
    ['an empty file', { format: FileFormat.TXT, content: ' ' }],
  ])('refuses %s', async (_, input) => {
    expect((await run([input, input])).result).toMatchObject({
      ok: false,
      errorCode: FileErrorCode.SOURCE_CORRUPT,
    });
  });

  it('refuses a DOCX with an entity declaration or an encrypted one', async () => {
    const xml = '<!DOCTYPE d [<!ENTITY a "aaaa">]><d>&a;</d>';
    const content = await zipOf({ 'word/document.xml': xml });
    const bomb = { format: FileFormat.DOCX, content };
    expect((await run([bomb, bomb])).result).toMatchObject({
      errorCode: FileErrorCode.SOURCE_CORRUPT,
    });
    const locked = { format: FileFormat.DOCX, content: Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 1]) };
    expect((await run([locked, locked])).result).toMatchObject({
      errorCode: FileErrorCode.PASSWORD_REQUIRED,
    });
  });

  it('refuses a DOCX whose text was changed without its checksum', async () => {
    const xml = (pay: string): string =>
      `<w:document xmlns:w="w"><w:body><w:p><w:r><w:t>pay ${pay}</w:t></w:r></w:p></w:body></w:document>`;
    const made = (pay: string): Input => ({
      format: FileFormat.DOCX,
      content: rawZip([{ name: 'word/document.xml', content: xml(pay), crc: crc32(xml('1000')) }]),
    });
    expect((await run([made('1000'), made('1000')])).json().identical).toBe(true);
    expect((await run([made('1000'), made('9000')])).result).toMatchObject({
      ok: false,
      errorCode: FileErrorCode.SOURCE_CORRUPT,
    });
  });
});

describe('a CSV beside the sheet it was saved from', () => {
  const sheet = async (cells: (string | number | boolean)[][]): Promise<Input> => {
    const typeOf = { string: String, number: Number, boolean: Boolean };
    const rows = cells.map((row) =>
      row.map((value) => ({ value, type: typeOf[typeof value as keyof typeof typeOf] })),
    );
    const bytes = await writeXlsxFile(rows as never).toBuffer();
    return { format: FileFormat.XLSX, content: bytes };
  };

  it('counts 5.00 and TRUE as the 5 and the yes of the sheet, and still sees a change', async () => {
    const book = await sheet([
      ['id', 'price', 'paid', 'code'],
      ['a', 5, true, '007'],
      ['b', 19.99, false, '7'],
    ]);
    const same = await run([csv('id,price,paid,code\na,5.00,TRUE,007\nb,19.990,FALSE,7\n'), book]);
    expect(same.json().differences).toEqual([]);
    const changed = await run([csv('id,price,paid,code\na,5.01,TRUE,7\nb,19.99,FALSE,7\n'), book]);
    expect(changed.json().differences.map((item) => item.place['column'])).toEqual([
      'price',
      'code',
    ]);
  });

  it('still tells 5.00 from 5 between two CSV files', async () => {
    const { json: report } = await run([csv('id,p\na,5.00\n'), csv('id,p\na,5\n')]);
    expect(report().differences).toHaveLength(1);
  });
});

describe('how a report reads', () => {
  const moved = [csv('id,x\na,1\nb,2\n'), csv('id,x\nb,"3\n4"\na,1\n')];

  it('writes the place in Arabic with its own comma and an arrow that points the way it is read', async () => {
    const { text } = await run(moved, FileFormat.HTML, { locale: 'ar' });
    expect(text).toContain('صف 2 ← 1، المفتاح id = b');
    const english = await run(moved, FileFormat.HTML);
    expect(english.text).toContain('Row 2 → 1, Key id = b');
  });

  it('gives the sheet report readable columns, right to left in Arabic', async () => {
    const { bytes } = await run(moved, FileFormat.XLSX, { locale: 'ar' });
    const parts = await readParts(bytes, /sheet1\.xml$|styles\.xml$/, {
      maxEntries: 100,
      maxTextBytes: 1e6,
    });
    const xml = [...parts.values()].join('');
    expect(xml).toContain('rightToLeft="1"');
    expect([...xml.matchAll(/<col [^>]*width="(\d+)"/g)].map((match) => Number(match[1]))).toEqual(
      expect.arrayContaining([8]),
    );
    expect(xml).toContain('<b/>');
    expect(xml).toContain('wrapText');
  });
});

describe('compare engine: one long name in every line of the report', () => {
  const LONG = 'x'.repeat(100_000);
  const rows = (count: number): string =>
    Array.from({ length: count }, (_, at) => `${String(at)},${String(count)}`).join('\n');

  it.each([FileFormat.TXT, FileFormat.XLSX])(
    'refuses before it writes a column name on every row, to %s',
    async (output) => {
      const files = [csv(`id,${LONG}\n${rows(1)}`), csv(`id,${LONG}\n${rows(1500)}`)];
      const started = process.memoryUsage().rss;
      const { result } = await run(files, output);
      expect(result).toMatchObject({ errorParams: { limit: 'outputBytes' } });
      expect(process.memoryUsage().rss - started).toBeLessThan(200_000_000);
    },
  );

  it('refuses before it writes a path in every line', async () => {
    const list = (sign: number): number[] =>
      Array.from({ length: 1500 }, (_, at) => sign * (at + 1));
    const { result } = await run([json({ [LONG]: list(1) }), json({ [LONG]: list(-1) })]);
    expect(result).toMatchObject({ errorParams: { limit: 'outputBytes' } });
  });
});
