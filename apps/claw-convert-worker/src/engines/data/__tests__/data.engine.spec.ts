import { dataEngineSettings, settingValues } from '@claw/shared-convert';
import {
  FileEngineId,
  FileErrorCode,
  FileFilterComparator,
  FileFormat,
  type FileJobResult,
  type FileOp,
  FileOpType,
} from '@claw/shared-types';
import { readFile } from 'node:fs/promises';
import { crc32 } from 'node:zlib';
import writeXlsxFile from 'write-excel-file/node';

import { rawZip } from '../../archive/__tests__/fixtures';
import { testJob } from '../../../core/testing/job.fixture';
import { verifyOutputs } from '../../../core/jobs/verify-outputs.utility';
import { createDataEngine, DATA_REASON_MESSAGES, DATA_TRANSLATIONS } from '../index';
import { readPackage, writeZip } from '../utilities/zip.utility';
import { cpuMs } from '../../../core/__tests__/cpu-time.fixtures';

type Input = { format: FileFormat; content: Buffer | string };

const disposers: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const dispose of disposers.splice(0)) {
    await dispose();
  }
});

async function run(
  inputs: Input[],
  outputFormat: FileFormat,
  ops: FileOp[] = [],
  values: Parameters<typeof createDataEngine>[0] = {},
): Promise<{ result: FileJobResult; texts: string[]; files: Buffer[] }> {
  const { job, dispose } = await testJob({
    engine: FileEngineId.DATA,
    inputs,
    outputFormat,
    ops,
  });
  disposers.push(dispose);
  const result = await createDataEngine(values).run(job);
  const files: Buffer[] = [];
  if (result.ok) {
    // The worker's own check must accept everything the engine reports.
    const verified = await verifyOutputs(result, job.scratchDir, job.limits);
    expect(verified.ok).toBe(true);
    for (const output of result.outputs) {
      files.push(await readFile(output.path));
    }
  }
  return { result, files, texts: files.map((file) => file.toString('utf8').replace('\uFEFF', '')) };
}

const csv = (content: string): Input => ({ format: FileFormat.CSV, content });
const json = (content: string): Input => ({ format: FileFormat.JSON, content });

function codeOf(result: FileJobResult): string {
  return result.ok ? 'ok' : result.errorCode;
}

const PEOPLE = 'name,age,city,id\nSara,31,القاهرة,007\nBob,25,Paris,012\nBob,25,Paris,012\n';

describe('data engine conversions', () => {
  it('types CSV columns only when reversible', async () => {
    const { texts } = await run([csv(PEOPLE)], FileFormat.JSON);
    expect(JSON.parse(texts[0] ?? '')[0]).toEqual({
      name: 'Sara',
      age: 31,
      city: 'القاهرة',
      id: '007',
    });
  });

  it.each([
    FileFormat.XLSX,
    FileFormat.ODS,
    FileFormat.PARQUET,
    FileFormat.YAML,
    FileFormat.TOML,
    FileFormat.XML,
    FileFormat.JSON,
    FileFormat.TSV,
  ])('round trips CSV through %s without changing a value', async (format) => {
    const there = await run([csv(PEOPLE)], format);
    expect(codeOf(there.result)).toBe('ok');
    const back = await run([{ format, content: there.files[0] ?? '' }], FileFormat.CSV);
    expect(back.texts[0]).toBe(PEOPLE.replaceAll('\n', '\r\n'));
  });

  it('keeps big integers in JSON, YAML, SQL and CSV', async () => {
    const source = json('[{"id":12345678901234567890,"n":1.5}]');
    for (const format of [FileFormat.JSON, FileFormat.YAML, FileFormat.SQL, FileFormat.CSV]) {
      const { texts } = await run([source], format);
      expect(texts[0]).toContain('12345678901234567890');
    }
  });

  it('writes a BOM, guards formulas and quotes SQL', async () => {
    const hostile = csv('a,b\n=1+1,"x\'); DROP TABLE y;--"\n-5,ok\n');
    const out = await run([hostile], FileFormat.CSV);
    expect(out.files[0]?.subarray(0, 3)).toEqual(Buffer.from([0xef, 0xbb, 0xbf]));
    expect(out.texts[0]).toContain("'=1+1");
    expect(out.texts[0]).toContain('-5,ok');
    const sql = await run([hostile], FileFormat.SQL);
    expect(sql.texts[0]).toContain("'x''); DROP TABLE y;--'");
  });

  it('defuses a formula behind a full-width sign or a hidden mark', async () => {
    const out = await run([json('[{"a":"\uFF1DHYPERLINK(1)","b":"\\u200B=1+1"}]')], FileFormat.CSV);
    expect(out.texts[0]).toContain("'\uFF1DHYPERLINK(1),'\u200B=1+1");
  });

  it('reads semicolons, UTF-16 and NDJSON', async () => {
    const semi = await run([csv('a;b\n1,5;2\n')], FileFormat.JSON);
    expect(JSON.parse(semi.texts[0] ?? '')).toEqual([{ a: '1,5', b: 2 }]);
    const utf16 = Buffer.from('\uFEFFa,b\n1,é\n', 'utf16le');
    const wide = await run([{ format: FileFormat.CSV, content: utf16 }], FileFormat.TSV);
    expect(wide.texts[0]).toBe('a\tb\r\n1\té\r\n');
    const lines = await run([json('{"a":1}\n{"a":2}\n')], FileFormat.CSV);
    expect(lines.texts[0]).toBe('a\r\n1\r\n2\r\n');
  });

  it('passes a document between tree formats and flattens to a table', async () => {
    const source = json('{"server":{"port":80,"hosts":["a","b"]}}');
    const toml = await run([source], FileFormat.TOML);
    expect(toml.texts[0]).toContain('[server]');
    const flat = await run([source], FileFormat.CSV);
    expect(flat.result.ok && flat.result.lossNotes).toContain('layout');
  });

  it('reads workbook cells by reference, dates and several sheets', async () => {
    const workbook = await writeXlsxFile([
      {
        sheet: 'First',
        data: [
          [{ value: 'a' }, { value: 'b' }, { value: 'when' }],
          [
            null,
            { value: 2, type: Number },
            { value: new Date('2026-01-02'), type: Date, format: 'yyyy-mm-dd' },
          ],
        ],
      },
      { sheet: 'Second', data: [[{ value: 'z' }], [{ value: '1' }]] },
    ]).toBuffer();
    const input = { format: FileFormat.XLSX, content: workbook };
    const all = await run([input], FileFormat.CSV);
    expect(all.texts).toEqual(['a,b,when\r\n,2,2026-01-02\r\n', 'z\r\n1\r\n']);
    const second = await run([input], FileFormat.JSON, [{ type: FileOpType.SHEETS, keep: [2] }]);
    expect(JSON.parse(second.texts[0] ?? '')).toEqual([{ z: '1' }]);
    const which = await run([input], FileFormat.CSV, [{ type: FileOpType.SORT, column: 1 }]);
    expect(codeOf(which.result)).toBe(FileErrorCode.NEEDS_CONFIRM);
  });
});

describe('data engine operations', () => {
  it('dedupes, filters, sorts and selects', async () => {
    const { texts } = await run([csv(PEOPLE)], FileFormat.CSV, [
      { type: FileOpType.DEDUPE },
      { type: FileOpType.FILTER, column: 2, comparator: FileFilterComparator.GREATER, value: 10 },
      { type: FileOpType.SORT, column: 2 },
      { type: FileOpType.COLUMNS, keep: [1, 2] },
    ]);
    expect(texts[0]).toBe('name,age\r\nBob,25\r\nSara,31\r\n');
  });

  it('merges by column name in the asked order', async () => {
    const { texts } = await run([csv('a,b\n1,2\n'), csv('b,c\n3,4\n')], FileFormat.CSV, [
      { type: FileOpType.MERGE, order: [2, 1] },
    ]);
    expect(texts[0]).toBe('b,c,a\r\n3,4,\r\n2,,1\r\n');
  });

  it('asks before merging tables with nothing in common', async () => {
    const { result } = await run([csv('a\n1\n'), csv('b\n2\n')], FileFormat.CSV, [
      { type: FileOpType.MERGE },
    ]);
    expect(codeOf(result)).toBe(FileErrorCode.NEEDS_CONFIRM);
  });

  it('splits by column and refuses too many parts with the number', async () => {
    const split = await run([csv(PEOPLE)], FileFormat.CSV, [
      { type: FileOpType.SPLIT, byColumn: 3 },
    ]);
    expect(split.texts).toHaveLength(2);
    const rows = `a\n${Array.from({ length: 30 }, (_, index) => String(index)).join('\n')}\n`;
    const many = await run([csv(rows)], FileFormat.CSV, [{ type: FileOpType.SPLIT, every: 1 }]);
    expect(many.result).toMatchObject({
      errorCode: FileErrorCode.LIMIT_EXCEEDED,
      errorParams: { got: 30, max: 20 },
    });
  });

  it('refuses an empty result and positions outside the file', async () => {
    const none = await run([csv(PEOPLE)], FileFormat.CSV, [
      { type: FileOpType.FILTER, column: 1, comparator: FileFilterComparator.EQUALS, value: 'zz' },
    ]);
    expect(codeOf(none.result)).toBe(FileErrorCode.CONVERSION_FAILED);
    for (const column of [0, 9, 1.5]) {
      const bad = await run([csv(PEOPLE)], FileFormat.CSV, [{ type: FileOpType.SORT, column }]);
      expect(codeOf(bad.result)).toBe(FileErrorCode.UNSUPPORTED_SOURCE);
    }
  });

  it('lists what a batch missed', async () => {
    const { result } = await run([csv('a\n1\n'), json('{broken')], FileFormat.XLSX);
    expect(result).toMatchObject({
      ok: true,
      missed: [{ inputIndex: 1, errorCode: FileErrorCode.SOURCE_CORRUPT }],
    });
  });
});

describe('data engine hostile inputs', () => {
  const refuses = async (input: Input, code: FileErrorCode, values = {}): Promise<void> => {
    const { result } = await run([input], FileFormat.CSV, [], values);
    expect(codeOf(result)).toBe(code);
  };

  it('refuses broken, binary and empty files', async () => {
    await refuses(csv('a,b\n"unterminated'), FileErrorCode.SOURCE_CORRUPT);
    await refuses(csv('a\u0000\u0001b'), FileErrorCode.SOURCE_CORRUPT);
    await refuses(csv('   \n'), FileErrorCode.SOURCE_CORRUPT);
    await refuses(json('{"a":'), FileErrorCode.SOURCE_CORRUPT);
    for (const format of [FileFormat.XLSX, FileFormat.ODS, FileFormat.PARQUET]) {
      await refuses({ format, content: 'not really' }, FileErrorCode.SOURCE_CORRUPT);
      await refuses(
        { format, content: Buffer.from('PK\u0003\u0004junk') },
        FileErrorCode.SOURCE_CORRUPT,
      );
    }
  });

  it('refuses entities, custom tags and alias bombs', async () => {
    const xml = '<!DOCTYPE a [<!ENTITY x SYSTEM "file:///etc/passwd">]><a>&x;</a>';
    await refuses({ format: FileFormat.XML, content: xml }, FileErrorCode.REFUSED_UNSAFE);
    const tag = 'a: !!js/function "() => 1"';
    await refuses({ format: FileFormat.YAML, content: tag }, FileErrorCode.REFUSED_UNSAFE);
    let bomb = 'a0: &a0 [x,x,x,x,x,x,x,x,x]\n';
    for (let level = 1; level < 8; level += 1) {
      const previous = `*a${String(level - 1)}`;
      bomb += `a${String(level)}: &a${String(level)} [${Array(9).fill(previous).join(',')}]\n`;
    }
    await refuses({ format: FileFormat.YAML, content: bomb }, FileErrorCode.LIMIT_EXCEEDED);
  });

  it('refuses deep nesting and over-limit tables', async () => {
    const deep = `${'['.repeat(200)}1${']'.repeat(200)}`;
    await refuses(json(deep), FileErrorCode.LIMIT_EXCEEDED);
    await refuses(csv('a\n1\n2\n3\n'), FileErrorCode.LIMIT_EXCEEDED, { maxRows: 2 });
    await refuses(csv('a,b,c\n1,2,3\n'), FileErrorCode.LIMIT_EXCEEDED, { maxColumns: 2 });
  });

  it('refuses a far-away cell, macros, zip bombs and encrypted workbooks', async () => {
    const sheet = (body: string): Promise<Buffer> =>
      writeZip([{ name: 'xl/worksheets/sheet1.xml', bytes: Buffer.from(body) }]);
    const far = await sheet(
      '<worksheet><sheetData><c r="XFD1048576"><v>1</v></c></sheetData></worksheet>',
    );
    await refuses({ format: FileFormat.XLSX, content: far }, FileErrorCode.LIMIT_EXCEEDED);
    const macro = await writeZip([{ name: 'xl/vbaProject.bin', bytes: Buffer.from('x') }]);
    await refuses({ format: FileFormat.XLSX, content: macro }, FileErrorCode.REFUSED_UNSAFE);
    const huge = await sheet('0'.repeat(3_000_000));
    await refuses({ format: FileFormat.XLSX, content: huge }, FileErrorCode.LIMIT_EXCEEDED, {
      maxInflatedBytes: 1_048_576,
    });
    const ole = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0, 0]);
    await refuses({ format: FileFormat.XLSX, content: ole }, FileErrorCode.PASSWORD_REQUIRED);
  });

  it('bounds repeated ODS rows', async () => {
    const content = `<?xml version="1.0"?><d xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"><table:table table:name="s"><table:table-row table:number-rows-repeated="999999999"><table:table-cell><text:p>x</text:p></table:table-cell></table:table-row></table:table></d>`;
    const bomb = await writeZip([{ name: 'content.xml', bytes: Buffer.from(content) }]);
    await refuses({ format: FileFormat.ODS, content: bomb }, FileErrorCode.LIMIT_EXCEEDED);
  });

  it('obeys its switches', async () => {
    const off = createDataEngine({ sqlEnabled: false });
    expect(off.supports(FileFormat.CSV, null, FileFormat.SQL)).toBe(false);
    expect(off.supports(FileFormat.XLS, null, FileFormat.CSV)).toBe(false);
    expect(off.supports(FileFormat.CSV, { type: FileOpType.MUTE }, FileFormat.CSV)).toBe(false);
    const { result } = await run([csv('a\n1\n')], FileFormat.CSV, [], { enabled: false });
    expect(codeOf(result)).toBe(FileErrorCode.ENGINE_UNAVAILABLE);
  });

  it('has every message in all 13 locales', () => {
    const locales = Object.values(DATA_TRANSLATIONS);
    expect(locales).toHaveLength(13);
    for (const locale of locales) {
      for (const key of Object.values(DATA_REASON_MESSAGES)) {
        expect(locale[key]).toBeTruthy();
      }
    }
  });
});

describe('data engine review findings', () => {
  const parsed = (texts: string[]): unknown => JSON.parse(texts[0] ?? '');
  const file = (format: FileFormat, content: Buffer | string): Input => ({ format, content });

  it.each([
    ['pipes in the header', 'Options (S|M|L|XL),Price\nT-shirt S|M,20\nCap,5\n', 2],
    ['pipes in every record', 'Options (S|M|L),Price\nTee (S|M|L),20\nHat (S|M|L),5\n', 2],
    ['a line break in the first header cell', '"Name\nfull";Age;City\nSara;31;Cairo\n', 3],
    ['decimal commas', 'Betrag, EUR;Datum\n1,5;01.02.2024\n2,75;03.02.2024\n', 2],
    ['pipes in the header of a single column', 'Sizes S|M|L\n1\n2\n3\n', 1],
  ])('splits a CSV with %s where it should', async (_, content, columns) => {
    const { result, texts } = await run([csv(content)], FileFormat.JSON);
    expect(codeOf(result)).toBe('ok');
    const [row] = parsed(texts) as object[];
    expect(Object.keys(row ?? {})).toHaveLength(columns);
  });

  it('reopens its own CSV with the comma it wrote', async () => {
    const source = json('[{"Sizes S|M|L":"a|b|c"},{"Sizes S|M|L":"d|e|f"}]');
    const { result, texts } = await run([source], FileFormat.CSV);
    expect(codeOf(result)).toBe('ok');
    expect(texts[0]).toBe('Sizes S|M|L\r\na|b|c\r\nd|e|f\r\n');
  });

  it('decodes numeric character references once, and never in CDATA', async () => {
    const xml =
      '<r><p k="&#233;"><n>Caf&#233; &amp; Co</n></p><p k="b"><n>B&#x27;s &amp;#233;</n></p>' +
      '<p k="c"><n><![CDATA[&#233;]]></n></p></r>';
    const { texts } = await run([file(FileFormat.XML, xml)], FileFormat.JSON);
    expect(JSON.stringify(parsed(texts))).toContain('"Café & Co"');
    expect(JSON.stringify(parsed(texts))).toContain("B's &#233;");
    const table = await run([file(FileFormat.XML, xml)], FileFormat.CSV);
    expect(table.texts[0]).toContain('Café & Co,é');
    expect(table.texts[0]).toContain('&#233;,c');
  });

  const ods = async (rows: string): Promise<Input> => {
    const content = `<?xml version="1.0"?><d xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0">${rows}</d>`;
    return file(
      FileFormat.ODS,
      await writeZip([{ name: 'content.xml', bytes: Buffer.from(content) }]),
    );
  };
  const row = (cells: string): string => `<table:table-row>${cells}</table:table-row>`;

  it('never writes an ODS number that is a formula', async () => {
    const number = (value: string, shown: string): string =>
      row(
        `<table:table-cell office:value-type="float" office:value='${value}'><text:p>${shown}</text:p></table:table-cell>`,
      );
    const input = await ods(
      `<table:table table:name="s">${row('<table:table-cell><text:p>h</text:p></table:table-cell>')}${number('=HYPERLINK("http://evil")', '=1+1')}${number('-1.50', '-1.5')}</table:table>`,
    );
    const { texts } = await run([input], FileFormat.CSV);
    expect(texts[0]).toBe("h\r\n'=1+1\r\n-1.50\r\n");
  });

  it('guards a raw number whatever reader made it', async () => {
    const { delimitedWriter } = await import('../writers/delimited.writer');
    const { RawNumber } = await import('../raw-number');
    const table = {
      name: 't',
      columns: ['a'],
      rows: [[new RawNumber('=1+1')], [new RawNumber('-1.5e400')], [-1e21]],
    };
    const context = { values: { csvBom: false }, maxEntries: 1 } as never;
    const { bytes } = await delimitedWriter(',')(
      { name: '', content: { tables: [table] } },
      context,
    );
    expect(bytes.toString('utf8')).toBe("a\r\n'=1+1\r\n-1.5e400\r\n-1e+21\r\n");
  });

  it('skips blank sheets, which still count when a sheet is chosen by its place', async () => {
    const workbook = await writeXlsxFile([
      { sheet: 'Blank', data: [] },
      { sheet: 'Data', data: [[{ value: 'a' }], [{ value: '2' }], [{ value: '1' }]] },
      { sheet: 'Sheet3', data: [] },
    ]).toBuffer();
    const input = file(FileFormat.XLSX, workbook);
    const plain = await run([input], FileFormat.CSV);
    expect(plain.texts).toEqual(['a\r\n2\r\n1\r\n']);
    const sorted = await run([input], FileFormat.CSV, [{ type: FileOpType.SORT, column: 1 }]);
    expect(sorted.texts).toEqual(['a\r\n1\r\n2\r\n']);
    const second = await run([input], FileFormat.CSV, [{ type: FileOpType.SHEETS, keep: [2] }]);
    expect(second.texts).toEqual(['a\r\n2\r\n1\r\n']);
    const blank = await run([input], FileFormat.CSV, [{ type: FileOpType.SHEETS, keep: [1] }]);
    expect(blank.result).toMatchObject({ errorParams: { reason: 'empty' } });
  });

  const over = (value: number | string, comparator = FileFilterComparator.GREATER): FileOp => ({
    type: FileOpType.FILTER,
    column: 1,
    comparator,
    value,
  });
  const list = (...cells: string[]): Input => csv(`amount\n"${cells.join('"\n"')}"\n`);
  const cellsOf = (texts: string[]): string[] =>
    (texts[0] ?? '')
      .split('\r\n')
      .slice(1, -1)
      .map((line) => line.replaceAll('"', ''));

  it.each([
    [['1,200', '900', '$5,000', '300'], 500, ['1,200', '900', '$5,000']],
    [['1.200,50 €', '900', '499,99'], 500, ['1.200,50 €', '900']],
    [['1.200', '2.500', '99,50'], 500, ['1.200', '2.500']],
    [['12,34,567', '500'], '1,000', ['12,34,567']],
    [['١٬٢٠٠', '٣٠٠', '٩٠٠٫٥'], 500, ['١٬٢٠٠', '٩٠٠٫٥']],
    [['USD 700', '1 200', '20 EGP', 'n/a', '-'], 500, ['USD 700', '1 200']],
    [['600', '1.5e3', '0.7'], 500, ['600', '1.5e3']],
  ])('filters the amounts %j above %s', async (cells, value, kept) => {
    const { texts } = await run([list(...cells)], FileFormat.CSV, [over(value)]);
    expect(cellsOf(texts)).toEqual(kept);
  });

  it('compares negatives and equals by value', async () => {
    const input = list('(700)', '-600', '50-', '−20', '1,200');
    const below = await run([input], FileFormat.CSV, [over(-500, FileFilterComparator.LESS)]);
    expect(cellsOf(below.texts)).toEqual(['(700)', '-600']);
    const equal = await run([input], FileFormat.CSV, [over(1200, FileFilterComparator.EQUALS)]);
    expect(cellsOf(equal.texts)).toEqual(['1,200']);
  });

  it.each([['1.2k'], ['5 kg'], ['1,2,3'], ['10.0.0.1'], ['ABC 700'], ['2024-05-01']])(
    'refuses to compare %s with a number instead of dropping it',
    async (cell) => {
      const { result } = await run([list('900', cell)], FileFormat.CSV, [over(500)]);
      expect(result).toMatchObject({
        errorCode: FileErrorCode.UNSUPPORTED_SOURCE,
        errorParams: { reason: 'value_type', got: 1 },
      });
    },
  );

  it('still compares words and dates as text', async () => {
    const { texts } = await run([list('2024-05-01', '2023-01-01')], FileFormat.CSV, [
      over('2023-12-31'),
    ]);
    expect(cellsOf(texts)).toEqual(['2024-05-01']);
  });

  it('sorts amounts by value and codes by text', async () => {
    const amounts = list('1,200', 'n/a', '900', '$5,000', '', '300');
    const up = await run([amounts], FileFormat.CSV, [{ type: FileOpType.SORT, column: 1 }]);
    expect(cellsOf(up.texts)).toEqual(['300', '900', '1,200', '$5,000', 'n/a']);
    const down = await run([amounts], FileFormat.CSV, [
      { type: FileOpType.SORT, column: 1, descending: true },
    ]);
    expect(cellsOf(down.texts)).toEqual(['$5,000', '1,200', '900', '300', 'n/a']);
    const codes = await run([list('A12', '7', 'A2', 'B1')], FileFormat.CSV, [
      { type: FileOpType.SORT, column: 1 },
    ]);
    expect(cellsOf(codes.texts)).toEqual(['7', 'A2', 'A12', 'B1']);
  });

  it('refuses one very wide record before padding every other to it', async () => {
    const wide = `h\n${'1\n'.repeat(3000)}${','.repeat(1000)}1\n`;
    const { result } = await run([csv(wide)], FileFormat.CSV);
    expect(result).toMatchObject({ errorParams: { limit: 'columns', got: 1001, max: 500 } });
    const { tableFromRows } = await import('../utilities/cell.utility');
    const padded = vi.spyOn(Array, 'from');
    const context = { values: { maxColumns: 500, maxCells: 1000 }, maxEntries: 1 } as never;
    const rows = [...Array.from({ length: 100 }, () => ['1']), Array(50).fill('1') as string[]];
    padded.mockClear();
    try {
      expect(() => tableFromRows('t', rows, context)).toThrow('LIMIT_EXCEEDED');
      expect(padded).not.toHaveBeenCalled();
    } finally {
      padded.mockRestore();
    }
  });

  it('counts padded cells over all ODS sheets and all JSON tables', async () => {
    const cell = '<table:table-cell><text:p>x</text:p></table:table-cell>';
    const narrow = `<table:table-row table:number-rows-repeated="50">${cell}</table:table-row>`;
    const wide = row(
      '<table:table-cell table:number-columns-repeated="20"><text:p>x</text:p></table:table-cell>',
    );
    const sheet = `<table:table table:name="s">${narrow}${wide}</table:table>`;
    const sheets = await run([await ods(sheet + sheet)], FileFormat.CSV, [], { maxCells: 1500 });
    expect(sheets.result).toMatchObject({ errorParams: { limit: 'cells', got: 2040 } });
    const small = Array.from({ length: 50 }, () => ({ a: 1 }));
    const last = Object.fromEntries(Array.from({ length: 20 }, (_, index) => [`k${index}`, 1]));
    const table = [...small, last];
    const tree = json(JSON.stringify({ first: table, second: table }));
    const { result } = await run([tree], FileFormat.CSV, [], { maxCells: 1500 });
    expect(result).toMatchObject({ errorParams: { limit: 'cells', got: 2184 } });
  });

  it('refuses a header that repeats one name 60,000 times at once', async () => {
    const started = cpuMs();
    const names = `${Array(60_000).fill('a').join(',')}\n1\n`;
    const { result } = await run([csv(names)], FileFormat.CSV);
    expect(result).toMatchObject({ errorParams: { limit: 'columns', got: 60_000, max: 500 } });
    const { uniqueNames } = await import('../utilities/cell.utility');
    expect(uniqueNames(Array(60_000).fill('a') as string[], 'column').at(-1)).toBe('a_60000');
    expect(uniqueNames(['a', 'a_2', 'a', 'a', 'a_2', ''], 'column')).toEqual([
      'a',
      'a_2',
      'a_3',
      'a_4',
      'a_2_2',
      'column_6',
    ]);
    expect(cpuMs() - started).toBeLessThan(5000);
  });

  it('refuses a workbook whose sheet was changed without its checksum', async () => {
    const { files } = await run([csv('who,pay\nann,1000\n')], FileFormat.XLSX);
    const parts = await readPackage(files[0] as Buffer, {
      values: settingValues(dataEngineSettings),
      maxEntries: 100,
    });
    const tampered = (change: boolean): Buffer =>
      rawZip(
        parts.map(({ name, bytes }) => ({
          name,
          content: change ? Buffer.from(bytes.toString('utf8').replace('1000', '9000')) : bytes,
          crc: crc32(bytes),
        })),
      );
    const open = (content: Buffer): ReturnType<typeof run> =>
      run([{ format: FileFormat.XLSX, content }], FileFormat.CSV);
    expect((await open(tampered(false))).texts[0]).toContain('1000');
    expect((await open(tampered(true))).result).toMatchObject({
      ok: false,
      errorCode: FileErrorCode.SOURCE_CORRUPT,
    });
  });

  it('says which input each output came from, so one file keeps only its own provenance', async () => {
    const inputs = [csv('a\n1\n'), csv('a\n2\n')];
    const apart = await run(inputs, FileFormat.JSON);
    expect(apart.result.ok && apart.result.outputs.map((it) => it.sources)).toEqual([[0], [1]]);
    const merged = await run(inputs, FileFormat.JSON, [{ type: FileOpType.MERGE, order: [2, 1] }]);
    expect(merged.result.ok && merged.result.outputs.map((it) => it.sources)).toEqual([[1, 0]]);
  });
});
