import {
  FileEngineId,
  FileErrorCode,
  FileFormat,
  type FileJobResult,
  type FileOp,
  FileOpType,
} from '@claw/shared-types';
import { dataEngineSettings, settingValues } from '@claw/shared-convert';
import { readFile } from 'node:fs/promises';
import { afterEach, describe, expect, it } from 'vitest';

import { testJob } from '../../../core/testing/job.fixture';
import { createDataEngine } from '../index';
import { readPackage, writeZip } from '../utilities/zip.utility';
import { cpuMs } from '../../../core/__tests__/cpu-time.fixtures';

const disposers: (() => Promise<void>)[] = [];

afterEach(async () => {
  await Promise.all(disposers.splice(0).map((dispose) => dispose()));
});

async function limitOf(
  format: FileFormat,
  content: Buffer | string,
  output: FileFormat,
  ops: FileOp[] = [],
  values: Parameters<typeof createDataEngine>[0] = {},
): Promise<unknown> {
  const inputs = [{ format, content }];
  const { job, dispose } = await testJob({
    engine: FileEngineId.DATA,
    inputs,
    outputFormat: output,
    ops,
  });
  disposers.push(dispose);
  const result: FileJobResult = await createDataEngine(values).run(job);
  return result.ok || result.errorCode !== FileErrorCode.LIMIT_EXCEEDED
    ? result
    : result.errorParams?.['limit'];
}

const LONG = 'x'.repeat(100_000);

function ods(rows: string): Promise<Buffer> {
  const names = ['office', 'table', 'text'].map(
    (name) => `xmlns:${name}="urn:oasis:names:tc:opendocument:xmlns:${name}:1.0"`,
  );
  const xml = `<d ${names.join(' ')}><table:table table:name="s">${rows}</table:table></d>`;
  return writeZip([{ name: 'content.xml', bytes: Buffer.from(xml) }]);
}

function workbook(rows: string, target = 'worksheets/sheet1.xml'): Promise<Buffer> {
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const relations = 'http://schemas.openxmlformats.org/package/2006/relationships';
  const parts = {
    'xl/workbook.xml': `<workbook xmlns="${main}" xmlns:r="${office}"><sheets><sheet name="a" sheetId="1" r:id="r1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${relations}"><Relationship Id="r1" Type="${office}/worksheet" Target="${target}"/></Relationships>`,
    [`xl/${target}`]: `<worksheet xmlns="${main}"><sheetData><row r="1"><c r="A1"><v>1</v></c></row>${rows}</sheetData></worksheet>`,
  };
  return writeZip(
    Object.entries(parts).map(([name, text]) => ({ name, bytes: Buffer.from(text) })),
  );
}

describe('data engine: a small file that stands for a huge one', () => {
  it.each([FileFormat.CSV, FileFormat.JSON, FileFormat.ODS])(
    'counts the text of a repeated ODS cell every time it stands there, to %s',
    async (output) => {
      const cell = `<table:table-cell table:number-columns-repeated="10"><text:p>${LONG}</text:p></table:table-cell>`;
      const file = await ods(
        `<table:table-row table:number-rows-repeated="200">${cell}</table:table-row>`,
      );
      expect(await limitOf(FileFormat.ODS, file, output)).toBe('inflatedBytes');
    },
  );

  it('counts the text of YAML aliases, over all documents of the file', async () => {
    const one = `a: &a "${LONG}"\nb: [${Array(99).fill('*a').join(', ')}]\n`;
    const file = Array(12).fill(one).join('---\n');
    expect(await limitOf(FileFormat.YAML, file, FileFormat.JSON)).toBe('inflatedBytes');
  });

  it('counts a long column name once for every record that repeats it', async () => {
    const file = JSON.stringify([{ [LONG]: 1, b: 1 }, ...Array(1000).fill({ b: 1 })]);
    const op: FileOp = { type: FileOpType.SORT, column: 2 };
    expect(await limitOf(FileFormat.JSON, file, FileFormat.YAML, [op])).toBe('outputBytes');
    const inCsv = await limitOf(FileFormat.JSON, file, FileFormat.CSV, [op]);
    expect(inCsv).toMatchObject({ ok: true });
  });

  it('counts the fields around a list before it repeats them on every row', async () => {
    const around = Object.fromEntries(
      Array.from({ length: 20_000 }, (_, at) => [`f${String(at)}`, 1]),
    );
    const file = JSON.stringify({ ...around, list: Array(20_000).fill({ a: 1 }) });
    expect(await limitOf(FileFormat.JSON, file, FileFormat.CSV)).toBe('columns');
  });
});

describe('data engine: a far-away cell of a workbook', () => {
  it.each([
    ['in a sheet part with another name', '<row r="9"><c r="XFD1048576"/></row>', 'pages/one.xml'],
    ['in lower case', '<row r="9"><c r="xfd1048576"/></row>', undefined],
    ['with a character reference', '<row r="9"><c r="XFD&#49;048576"/></row>', undefined],
    ['with a longer number', '<row r="9"><c r="A10485760"/></row>', undefined],
    ['after another attribute', '<row r="9"><c x=">" r="XFD1048576"/></row>', undefined],
    ['told by its row alone', '<row r="99999999"><c><v>1</v></c></row>', undefined],
  ])('is refused %s', async (_, rows, target) => {
    const file = await workbook(rows, target);
    expect(await limitOf(FileFormat.XLSX, file, FileFormat.CSV)).toMatch(
      /^(?:rows|columns|cells)$/,
    );
  });

  it('still reads a sheet part with another name, and one without references', async () => {
    const file = await workbook('<row><c><v>2</v></c></row>', 'pages/one.xml');
    expect(await limitOf(FileFormat.XLSX, file, FileFormat.CSV)).toMatchObject({ ok: true });
  });
});

describe('data engine: a cell that starts like a formula is text in every output', () => {
  const cells = ['=HYPERLINK("http://x","y")', '+cmd|calc', '@SUM(A1)', '-2+3', '\t=1+1', '=1+1'];
  // The names of the columns are cells too.
  const table = `${cells.map((cell) => JSON.stringify(cell)).join(',')}\n${cells.map((cell) => JSON.stringify(cell)).join(',')}\n`;

  async function written(format: FileFormat): Promise<string> {
    const { job, dispose } = await testJob({
      engine: FileEngineId.DATA,
      inputs: [{ format: FileFormat.CSV, content: table }],
      outputFormat: format,
      ops: [],
    });
    disposers.push(dispose);
    const result = await createDataEngine().run(job);
    expect(result.ok).toBe(true);
    const path = result.ok ? (result.outputs[0]?.path ?? '') : '';
    const bytes = await readFile(path);
    const parts = await readPackage(bytes, {
      values: settingValues(dataEngineSettings),
      maxEntries: 100,
    });
    return parts.map((part) => part.bytes.toString('utf8')).join('\n');
  }

  it('is never written as a formula in an XLSX', async () => {
    const text = await written(FileFormat.XLSX);
    expect(text).not.toMatch(/<f[\s>/]/u);
    expect(text).toContain('HYPERLINK');
  });

  it('is never written as a formula in an ODS', async () => {
    const text = await written(FileFormat.ODS);
    expect(text).not.toContain('table:formula');
    expect(text).toContain('HYPERLINK');
  });
});

describe('data engine: the patterns that read a sheet stay linear on hostile text', () => {
  // Slow code needs minutes for these, linear code a fraction of a second. On CI the coverage counter makes every
  // character cost tens of times more: ten times longer texts took 16 seconds there and proved nothing more.
  const LONG_RUN = 100_000;
  // Each text is hostile to one pattern: many starts, one start that never ends, odd quotes, long
  // prefixes. A formula marker comes first so the formula patterns run too.
  it.each([
    ['many starts', '<c '.repeat(LONG_RUN)],
    ['one start, endless attributes', `<c ${'a="x" '.repeat(LONG_RUN)}`],
    ['odd quotes', `<c ${'"'.repeat(2 * LONG_RUN + 1)}`],
    ['mixed quotes', `<c ${`'"`.repeat(LONG_RUN)}`],
    ['endless blanks', `<c ${' '.repeat(4 * LONG_RUN)}`],
    ['repeated reference words', `<c${' r'.repeat(2 * LONG_RUN)}`],
    ['a blank run after the word r', `<c r${' '.repeat(4 * LONG_RUN)}`],
    ['long prefixes', `<${'a'.repeat(21)}:c `.repeat(LONG_RUN / 4)],
    ['prefix without colon', `<${'a'.repeat(4 * LONG_RUN)}`],
    ['formula cells without an end', '<c r="A1" t="e"><f>'.repeat(LONG_RUN / 4)],
    ['type attribute scan', `<c ${'x '.repeat(2 * LONG_RUN)}t="`],
  ])('reads %s in a fraction of a second', async (_, hostile) => {
    const file = await workbook(`<f/>${hostile}`);
    const start = cpuMs();
    const answer = await limitOf(FileFormat.XLSX, file, FileFormat.CSV);
    expect(cpuMs() - start).toBeLessThan(4000);
    expect(answer).not.toMatchObject({ errorCode: FileErrorCode.CONVERSION_FAILED });
  });
});

describe('data engine: one tag with millions of attributes', () => {
  // The workbook library takes four times as long for twice the attributes: 9 seconds for 12 MB.
  const attributes = Array.from({ length: 1_500_000 }, (_, at) => `a${String(at)}="x"`).join(' ');
  const refused = {
    errorCode: FileErrorCode.SOURCE_CORRUPT,
    errorParams: { reason: 'workbook' },
  };

  it.each([
    ['an XLSX cell', (): Promise<Buffer> => workbook(`<row><c ${attributes}/></row>`)],
    ['an ODS row', (): Promise<Buffer> => ods(`<table:table-row ${attributes}/>`)],
  ])('is refused at once in %s', async (_, build) => {
    const format = _ === 'an XLSX cell' ? FileFormat.XLSX : FileFormat.ODS;
    // Making the hostile file took half of the time on CI, and it is not what is measured.
    const file = await build();
    const start = cpuMs();
    expect(await limitOf(format, file, FileFormat.CSV)).toMatchObject(refused);
    expect(cpuMs() - start).toBeLessThan(4000);
  });
});

it('refuses an ODS with thousands of namespaces, copied for every tag', async () => {
  const many = Array.from({ length: 5000 }, (_, at) => ` xmlns:n${String(at)}="u"`).join('');
  const file = await ods(`<table:table-row${many}/>`);
  expect(await limitOf(FileFormat.ODS, file, FileFormat.CSV)).toMatchObject({
    errorCode: FileErrorCode.SOURCE_CORRUPT,
    errorParams: { reason: 'workbook' },
  });
});
