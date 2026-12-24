import {
  FileEngineId,
  FileErrorCode,
  FileFilterComparator,
  FileFormat,
  type FileJobResult,
  type FileOp,
  FileOpType,
} from '@claw/shared-types';
import iconv from 'iconv-lite';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { brotliCompressSync, gzipSync, zstdCompressSync } from 'node:zlib';
import { parquetWriteBuffer } from 'hyparquet-writer';

import { testJob } from '../../../core/testing/job.fixture';
import { createDataEngine } from '../index';
import { readPackage, writeZip } from '../utilities/zip.utility';

/**
 * What the file studio's container run found (scripts/qa/file-studio/cases/data.mjs), as unit tests.
 */
type Input = { format: FileFormat; content: Buffer | string };

const disposers: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const dispose of disposers.splice(0)) {
    await dispose();
  }
});

async function run(
  inputs: Input | Input[],
  outputFormat: FileFormat,
  ops: FileOp[] = [],
): Promise<{ result: FileJobResult; text: string; bytes: Buffer }> {
  const { job, dispose } = await testJob({
    engine: FileEngineId.DATA,
    inputs: Array.isArray(inputs) ? inputs : [inputs],
    outputFormat,
    ops,
  });
  disposers.push(dispose);
  const result = await createDataEngine().run(job);
  const bytes = result.ok ? await readFile(result.outputs[0].path) : Buffer.alloc(0);
  return { result, bytes, text: bytes.toString('utf8').replace('\uFEFF', '') };
}

const csv = (content: Buffer | string): Input => ({ format: FileFormat.CSV, content });
const json = (content: string): Input => ({ format: FileFormat.JSON, content });
const lines = (text: string): string[] => text.split('\r\n').slice(0, -1);

async function parts(bytes: Buffer): Promise<Map<string, string>> {
  const context = { values: { maxInflatedBytes: 1e9 }, maxEntries: 100 } as never;
  const entries = await readPackage(bytes, context);
  return new Map(entries.map((entry) => [entry.name, entry.bytes.toString('utf8')]));
}

const workbook = async (rows: string): Promise<Input> => ({
  format: FileFormat.XLSX,
  content: await writeZip(
    [
      [
        '[Content_Types].xml',
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/></Types>',
      ],
      [
        'xl/workbook.xml',
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="S" sheetId="1" r:id="r1"/></sheets></workbook>',
      ],
      [
        'xl/_rels/workbook.xml.rels',
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="r2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
      ],
      [
        'xl/styles.xml',
        '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cellXfs count="4"><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="22"/><xf numFmtId="21"/></cellXfs></styleSheet>',
      ],
      [
        'xl/worksheets/sheet1.xml',
        `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows}</sheetData></worksheet>`,
      ],
    ].map(([name = '', text = '']) => ({ name, bytes: Buffer.from(text) })),
  ),
});

const NS =
  'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"';
const ods = async (rows: string, namespaces = NS): Promise<Input> => ({
  format: FileFormat.ODS,
  content: await writeZip([
    {
      name: 'content.xml',
      bytes: Buffer.from(
        `<?xml version="1.0"?><d ${namespaces}><table:table table:name="s">${rows}</table:table></d>`,
      ),
    },
  ]),
});

describe('delimited files people really have', () => {
  it('quotes a line break inside a cell, whatever the line ends are', async () => {
    const { text } = await run(csv('a,b\n1,"two\nlines"\n'), FileFormat.CSV);
    expect(text).toBe('a,b\r\n1,"two\nlines"\r\n');
  });

  it.each([
    ['an Excel separator line', 'sep=;\r\na;b\r\n1,5;2\r\n', 'a,b\r\n"1,5",2\r\n'],
    ['a space after every comma', 'n, city\nM, "Giza, EG"\n', 'n,city\r\nM,"Giza, EG"\r\n'],
    ['an inch mark in a cell', 'i,p\nTV 27" wide,2\n', 'i,p\r\n"TV 27"" wide",2\r\n'],
  ])('reads %s', async (_, source, wanted) => {
    expect((await run(csv(source), FileFormat.CSV)).text).toBe(wanted);
  });

  it('leaves phone numbers and dashes alone, and still defuses formulas', async () => {
    const source = csv('p\n+201001234567\n-\n-5%\n+20 (100) 123\n-1+cmd\n-1+2\n+A1\n');
    expect(lines((await run(source, FileFormat.CSV)).text).slice(1)).toEqual([
      '+201001234567',
      '-',
      '-5%',
      '+20 (100) 123',
      "'-1+cmd",
      "'-1+2",
      "'+A1",
    ]);
  });

  it.each([
    ['win1251', 'имя;город\nИван;Москва\nОльга;Казань\n', 'Москва'],
    ['win1252', 'name;city\nGarcía;Málaga\nZoë;Köln\n', 'Málaga'],
    ['win1255', 'שם;עיר\nדני;חיפה\n', 'חיפה'],
    ['win1256', 'الاسم,السن\nمنى,30\n', 'منى'],
    ['shiftjis', '名前,都市\n田中太郎,東京都\n鈴木花子,大阪府\n', '東京都'],
    ['gbk', '姓名,城市\n王小明,北京\n李雷,上海\n', '北京'],
    ['euc-kr', '이름,도시\n김철수,서울\n', '서울'],
    ['utf16-le', 'الاسم;المدينة\nمنى;القاهرة\n', 'القاهرة'],
    ['utf16-be', 'name;city\nZoë;Köln\n', 'Köln'],
  ])('reads a short %s file without a mark', async (encoding, words, cell) => {
    const { text } = await run(csv(iconv.encode(words, encoding)), FileFormat.CSV);
    expect(text).toContain(cell);
    expect(text).not.toContain('\uFFFD');
  });
});

describe('what is not text', () => {
  it('refuses bytes that read as no language, even without a zero byte', async () => {
    const noise = Buffer.from(
      Array.from({ length: 4000 }, (_, at) => 1 + ((at * at * 7 + at * 131) % 255)),
    );
    const { result } = await run(csv(noise), FileFormat.XLSX);
    expect(result).toMatchObject({
      errorCode: FileErrorCode.SOURCE_CORRUPT,
      errorParams: { reason: 'encoding' },
    });
  });
});

describe('numbers and dates in typed files', () => {
  it('makes prices numbers that keep showing their decimals', async () => {
    const source = csv('p,v,code\n19.99,1.1,007\n5.00,1.10,012\n');
    const sheet = await parts((await run(source, FileFormat.XLSX)).bytes);
    expect(sheet.get('xl/worksheets/sheet1.xml')).toMatch(/<c r="A3"[^>]*><v>5<\/v>/);
    // Built-in format 2 is 0.00.
    expect(sheet.get('xl/styles.xml')).toContain('numFmtId="2"');
    expect((await run(source, FileFormat.JSON)).text).toContain('"p": 5.00,');
    expect((await run(source, FileFormat.YAML)).text).toMatch(/p: 5\n +v: "1.10"/);
    expect((await run(source, FileFormat.SQL)).text).toContain("(5.00, '1.10', '012')");
    // Versions keep their text: 1.10 is not 1.1.
    expect((await run(source, FileFormat.JSON)).text).toContain('"v": "1.10"');
  });

  it('makes ISO dates real dates in a workbook, and gives the same text back', async () => {
    const source = csv('d\n2024-01-05\n2024-02-29\n');
    for (const format of [FileFormat.XLSX, FileFormat.ODS]) {
      const made = await run(source, format);
      const back = await run({ format, content: made.bytes }, FileFormat.CSV);
      expect(back.text).toBe('d\r\n2024-01-05\r\n2024-02-29\r\n');
    }
    const sheet = await parts((await run(source, FileFormat.XLSX)).bytes);
    expect(sheet.get('xl/worksheets/sheet1.xml')).toContain('<v>45296</v>');
    const table = await parts((await run(source, FileFormat.ODS)).bytes);
    expect(table.get('content.xml')).toContain('office:date-value="2024-01-05"');
  });

  it('gives ODS cells the look of what they hold', async () => {
    const { bytes } = await run(
      csv('اسم,p,d\nx,5.00,2024-01-05\ny,19.99,2024-02-29\n'),
      FileFormat.ODS,
    );
    const xml = (await parts(bytes)).get('content.xml') ?? '';
    expect(xml).toContain('table:style-name="right-to-left"');
    expect(xml).toContain('<table:table-cell table:style-name="day" office:value-type="date"');
    expect(xml).toContain(
      '<table:table-cell table:style-name="decimals-2" office:value-type="float"',
    );
    // Every style a cell, column or table asks for is there.
    const asked = [...xml.matchAll(/table:style-name="([^"]+)"/g)].map((match) => match[1]);
    const named = new Set([...xml.matchAll(/style:name="([^"]+)"/g)].map((match) => match[1]));
    expect(asked.filter((name) => !named.has(name))).toEqual([]);
  });

  it('writes sheet dates and times as people read them', async () => {
    const cell = (ref: string, style: number, value: number): string =>
      `<c r="${ref}" s="${String(style)}"><v>${String(value)}</v></c>`;
    const input = await workbook(
      `<row r="1"><c r="A1" t="str"><v>d</v></c><c r="B1" t="str"><v>dt</v></c><c r="C1" t="str"><v>t</v></c></row><row r="2">${cell('A2', 1, 45_296)}${cell('B2', 2, 45_296.604_166_666_66)}${cell('C2', 3, 0.385_416_666_7)}</row>`,
    );
    const want = ['2024-01-05', '2024-01-05T14:30:00', '09:15:00'];
    expect((await run(input, FileFormat.CSV)).text).toBe(`d,dt,t\r\n${want.join(',')}\r\n`);
    for (const format of [FileFormat.JSON, FileFormat.YAML, FileFormat.TOML, FileFormat.ODS]) {
      const made = await run(input, format);
      const back = await run({ format, content: made.bytes }, FileFormat.CSV);
      expect(back.text).toBe(`d,dt,t\r\n${want.join(',')}\r\n`);
    }
    const again = await run(input, FileFormat.XLSX);
    const styles = (await parts(again.bytes)).get('xl/styles.xml');
    expect(styles).toContain('yyyy-mm-dd hh:mm:ss');
    const back = await run({ format: FileFormat.XLSX, content: again.bytes }, FileFormat.CSV);
    expect(back.text).toBe(`d,dt,t\r\n${want.join(',')}\r\n`);
  });

  it('refuses formulas that were never calculated instead of blanking them', async () => {
    const rows = (formula: string): string =>
      `<row r="1"><c r="A1" t="str"><v>total</v></c></row><row r="2"><c r="A2">${formula}</c></row>`;
    for (const formula of ['<f>1+1</f><v></v>', '<f>1+1</f>', '<f>1+1</f><v/>']) {
      const { result } = await run(await workbook(rows(formula)), FileFormat.CSV);
      expect(result).toMatchObject({
        errorCode: FileErrorCode.UNSUPPORTED_SOURCE,
        errorParams: { reason: 'formula_values', got: 1 },
      });
    }
    const saved = await run(await workbook(rows('<f>1+1</f><v>2</v>')), FileFormat.CSV);
    expect(saved.text).toBe('total\r\n2\r\n');
  });

  it('opens a workbook that keeps printer settings, as most printed ones do', async () => {
    const input = await workbook(
      '<row r="1"><c r="A1"><v>1</v></c></row><row r="2"><c r="A2"><v>2</v></c></row>',
    );
    const entries = await readPackage(
      input.content as Buffer,
      {
        values: { maxInflatedBytes: 1e9 },
        maxEntries: 100,
      } as never,
    );
    const settings = {
      name: 'xl/printerSettings/printerSettings1.bin',
      bytes: Buffer.from([1, 2]),
    };
    const printed = await writeZip([...entries, settings]);
    const { text } = await run({ format: FileFormat.XLSX, content: printed }, FileFormat.CSV);
    expect(text).toBe('1\r\n2\r\n');
    const object = { name: 'xl/embeddings/oleObject1.bin', bytes: Buffer.from([1, 2]) };
    const { result } = await run(
      { format: FileFormat.XLSX, content: await writeZip([...entries, object]) },
      FileFormat.CSV,
    );
    expect(result).toMatchObject({ errorCode: FileErrorCode.REFUSED_UNSAFE });
  });

  it('keeps formula errors as the text the sheet shows', async () => {
    const input = await workbook(
      '<row r="1"><c r="A1" t="str"><v>x</v></c><c r="B1" t="str"><v>y</v></c></row><row r="2"><c r="A2" t="e"><f>1/0</f><v>#DIV/0!</v></c><c r="B2"><v>5</v></c></row>',
    );
    expect((await run(input, FileFormat.CSV)).text).toBe('x,y\r\n#DIV/0!,5\r\n');
  });

  it('wraps a cell of several lines, or the second one hides the row below', async () => {
    const { bytes } = await run(csv('a,b\n1,"two\nlines"\n'), FileFormat.XLSX);
    const book = await parts(bytes);
    expect(book.get('xl/styles.xml')).toContain('wrapText="1"');
    // LibreOffice does not work the height out by itself.
    expect(book.get('xl/worksheets/sheet1.xml')).toMatch(/<row r="2"[^>]* ht="30"/);
  });

  it('gives the sheet columns the width of their content', async () => {
    const { bytes } = await run(csv(`a,b\n1,${'long '.repeat(6)}x\n`), FileFormat.XLSX);
    const sheet = (await parts(bytes)).get('xl/worksheets/sheet1.xml') ?? '';
    const widths = [...sheet.matchAll(/<col [^>]*width="([\d.]+)"/g)].map((match) =>
      Number(match[1]),
    );
    expect(widths).toHaveLength(2);
    expect(widths[1]).toBeGreaterThan(30);
  });
});

describe('column order and names', () => {
  it.each([FileFormat.JSON, FileFormat.YAML, FileFormat.XML, FileFormat.XLSX])(
    'keeps year columns where they were through %s',
    async (format) => {
      const made = await run(csv('city,2023,2022\nCairo,5,4\nGiza,1,2\n'), format);
      const back = await run({ format, content: made.bytes }, FileFormat.CSV);
      expect(back.text.replaceAll('_', '')).toBe('city,2023,2022\r\nCairo,5,4\r\nGiza,1,2\r\n');
    },
  );

  it('reads year keys of nested and line-by-line JSON in the order they were written', async () => {
    const nested = await run(json('[{"n":"x","y":{"b":1,"2020":2}}]'), FileFormat.CSV);
    expect(lines(nested.text)[0]).toBe('n,y.b,y.2020');
    const perLine = await run(json('{"a":1,"2020":2}\n{"a":3,"2020":4}\n'), FileFormat.CSV);
    expect(lines(perLine.text)[0]).toBe('a,2020');
  });

  it('gives headers that XML would spell alike their own names', async () => {
    const made = await run(csv('Unit Price,Unit-Price,Unit_Price\n1,2,3\n4,5,6\n'), FileFormat.XML);
    expect(made.text).toContain(
      '<row><Unit_Price>1</Unit_Price><Unit-Price>2</Unit-Price><Unit_Price_2>3</Unit_Price_2></row>',
    );
  });

  it('merges tables whose headers differ only in case and spaces', async () => {
    const inputs = [csv('Name,City\nMona,Giza\n'), csv('name ,CITY,city\nLina,Rome,x\n')];
    const { text } = await run(inputs, FileFormat.CSV, [{ type: FileOpType.MERGE }]);
    expect(text).toBe('Name,City,city\r\nMona,Giza,\r\nLina,Rome,x\r\n');
  });
});

describe('documents that hold one list', () => {
  it('makes a row of each record and repeats the fields around the list', async () => {
    const reply = json('{"count":2,"results":[{"id":1,"n":{"x":5}},{"id":2,"count":9}]}');
    expect((await run(reply, FileFormat.CSV)).text).toBe(
      'count,id,n.x,results.count\r\n2,1,5,\r\n2,2,,9\r\n',
    );
  });

  it('does not let a namespace declaration hide the list', async () => {
    const xml =
      '<c:list xmlns:c="urn:x"><c:b id="1"><c:t>A</c:t></c:b><c:b id="2"><c:t>B</c:t></c:b></c:list>';
    const { text } = await run({ format: FileFormat.XML, content: xml }, FileFormat.CSV);
    expect(text).toBe('c:t,@id\r\nA,1\r\nB,2\r\n'.replaceAll('@id', "'@id"));
  });
});

describe('sorting and filtering dates', () => {
  const sorted = async (...days: string[]): Promise<string[]> => {
    const { text } = await run(csv(`d\n"${days.join('"\n"')}"\n`), FileFormat.CSV, [
      { type: FileOpType.SORT, column: 1 },
    ]);
    return lines(text)
      .slice(1)
      .map((line) => line.replaceAll('"', ''));
  };

  it.each([
    [['03/02/2024', '15/01/2024', '28/12/2023', 'n/a']],
    [['02/15/2024', '01/31/2024', '12/01/2023', 'n/a']],
    [['3.2.24', '15.1.24', '28.12.23', 'n/a']],
    [['٠٣/٠٢/٢٠٢٤', '١٥/٠١/٢٠٢٤', '٢٨/١٢/٢٠٢٣', 'n/a']],
    [['1 Feb 2024', '12-Jan-2024', '5 December 2023', 'n/a']],
    [['Feb 1, 2024', 'January 12, 2024', 'Dec 5, 2023', 'n/a']],
    [['1 فبراير 2024', '12 يناير 2024', '5 ديسمبر 2023', 'n/a']],
    [['1 février 2024', '12 janvier 2024', '5 déc. 2023', 'n/a']],
    [['1 февраля 2024', '12 января 2024', '5 декабря 2023', 'n/a']],
    [['05/01/2024 14:30', '05/01/2024 9:05', '28/12/2023 23:00', 'n/a']],
    [['1/2/2024 1:05 PM', '1/2/2024 9:00 AM', '12/28/2023 11:00 PM', 'n/a']],
  ])('sorts %j by day', async ([third = '', second = '', first = '', word = '']) => {
    expect(await sorted(third, second, first, word)).toEqual([first, second, third, word]);
  });

  it('filters by day whatever way the day is written, and refuses what it cannot read', async () => {
    const after = (value: string): FileOp => ({
      type: FileOpType.FILTER,
      column: 1,
      comparator: FileFilterComparator.GREATER,
      value,
    });
    const source = 'd,n\n03/02/2024,a\n15/01/2024,b\n28/12/2023,c\n';
    const { text } = await run(csv(source), FileFormat.CSV, [after('2024-01-10')]);
    expect(lines(text)).toEqual(['d,n', '03/02/2024,a', '15/01/2024,b']);
    const { result } = await run(csv(`${source}31/31/2024,d\n`), FileFormat.CSV, [
      after('2024-01-10'),
    ]);
    expect(result).toMatchObject({ errorParams: { reason: 'value_type', got: 1 } });
  });
});

describe('spreadsheets and Parquet from other programs', () => {
  const cell = (attributes: string, shown: string): string =>
    `<table:table-cell ${attributes}><text:p>${shown}</text:p></table:table-cell>`;
  const row = (...cells: string[]): string =>
    `<table:table-row>${cells.join('')}</table:table-row>`;
  const string = 'office:value-type="string"';

  it('reads LibreOffice times and calculated true and false', async () => {
    const input = await ods(
      row(cell(string, 't'), cell(string, 'ok')) +
        row(
          cell('office:value-type="time" office:time-value="PT09H15M00S"', '9:15 AM'),
          cell('table:formula="of:=TRUE()" office:value-type="float" office:value="1"', 'TRUE'),
        ),
    );
    expect((await run(input, FileFormat.CSV)).text).toBe('t,ok\r\n09:15:00,true\r\n');
  });

  it('reads any namespace prefix, comments, CDATA, spaces and nested spans in ODS', async () => {
    const other = NS.replace('xmlns:text=', 'xmlns:t=');
    const input = await ods(
      `<!-- a <b> --><table:table-row><table:table-cell><t:p>h</t:p></table:table-cell></table:table-row><table:table-row table:number-rows-repeated="2"><table:table-cell><t:p>a<t:s t:c="2"/>b<t:span>&lt;c&#233;&gt;</t:span></t:p><t:p><![CDATA[<x>]]></t:p></table:table-cell></table:table-row>`,
      other,
    );
    const { text } = await run(input, FileFormat.JSON);
    expect(JSON.parse(text)).toEqual([{ h: 'a  b<cé>\n<x>' }, { h: 'a  b<cé>\n<x>' }]);
  });

  it('refuses an ODS whose XML is broken', async () => {
    const { result } = await run(await ods('<table:table-row><table:table-cell>'), FileFormat.CSV);
    expect(result).toMatchObject({ errorCode: FileErrorCode.SOURCE_CORRUPT });
  });

  const parquet = (codec: string, compress: (bytes: Uint8Array) => Uint8Array): Buffer =>
    Buffer.from(
      parquetWriteBuffer({
        columnData: [{ name: 'منى', data: ['a', 'b'], type: 'STRING' }],
        codec: codec as never,
        compressors: { [codec]: compress },
      }),
    );

  it.each([
    ['GZIP', (bytes: Uint8Array): Uint8Array => gzipSync(bytes)],
    ['ZSTD', (bytes: Uint8Array): Uint8Array => zstdCompressSync(bytes)],
    ['BROTLI', (bytes: Uint8Array): Uint8Array => brotliCompressSync(bytes)],
  ])('reads %s Parquet', async (codec, compress) => {
    const content = parquet(codec, compress);
    const { text } = await run({ format: FileFormat.PARQUET, content }, FileFormat.CSV);
    expect(text).toBe('منى\r\na\r\nb\r\n');
  });

  it('says a Parquet codec is unsupported, not that the file is damaged', async () => {
    const content = parquet('LZ4_RAW', (bytes) => bytes);
    const { result } = await run({ format: FileFormat.PARQUET, content }, FileFormat.CSV);
    expect(result).toMatchObject({
      errorCode: FileErrorCode.UNSUPPORTED_SOURCE,
      errorParams: { reason: 'parquet_codec' },
    });
  });

  it('opens what pandas and LibreOffice saved', async () => {
    const folder = path.resolve(
      import.meta.dirname,
      '../../../../../../scripts/qa/file-studio/fixtures/data',
    );
    const sales = await readFile(path.join(folder, 'libreoffice.ods'));
    const { text } = await run({ format: FileFormat.ODS, content: sales }, FileFormat.CSV);
    expect(lines(text)[1]).toBe('شاي,3,19.99,59.97,2024-01-05,2024-01-05T14:30:00,true,0.15');
    const frame = await readFile(path.join(folder, 'pandas-zstd.parquet'));
    const read = await run({ format: FileFormat.PARQUET, content: frame }, FileFormat.CSV);
    expect(lines(read.text)[1]).toContain('منى,19.99,2024-01-05,2024-01-05T14:30:00,12.5');
  });
});
