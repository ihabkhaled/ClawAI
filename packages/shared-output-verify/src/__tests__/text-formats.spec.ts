import { FILE_CAPABILITY_MATRIX, FileEngineId, FileFormat, FileOpType } from '@claw/shared-types';
import { parquetWriteBuffer } from 'hyparquet-writer';

import { OutputOrigin } from '../output-origin.enum';
import { VerifyCheck } from '../verify-check.enum';
import { verifyOutput } from '../verify-output';
import { OUTPUT_VERIFIERS } from '../verifiers';
import type { VerifyVerdict } from '../verify.types';
import { zipOf } from './fixtures';

const verify = (content: Buffer | string, format: FileFormat): Promise<VerifyVerdict> =>
  verifyOutput(Buffer.from(content), { format, origin: OutputOrigin.CONVERT });

async function reason(content: Buffer | string, format: FileFormat): Promise<string> {
  const verdict = await verify(content, format);
  return verdict.ok ? 'ok' : String(verdict.errorParams?.['check'] ?? verdict.errorCode);
}

const lines = (...parts: string[]): string => parts.join('\r\n');

const EVENT = [
  'BEGIN:VEVENT',
  'UID:1@claw',
  'DTSTAMP:20261222T000000Z',
  'DTSTART;TZID="Africa/Cairo":20261223T090000',
  'SUMMARY:اجتماع طويل',
  '  الفريق',
  'END:VEVENT',
];
const calendar = (...inside: string[]): string =>
  lines('BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//claw//EN', ...inside, 'END:VCALENDAR', '');
const card = (...inside: string[]): string => lines('BEGIN:VCARD', 'VERSION:3.0', ...inside, '');
const notebook = (book: object): string => JSON.stringify({ metadata: {}, nbformat: 4, ...book });
const svg = (inside: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">${inside}</svg>`;
const tex = (body: string): string =>
  `% {\n\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}\n`;

const { CORRUPT, EMPTY, TYPE_MISMATCH } = VerifyCheck;

const cases: readonly (readonly [FileFormat, string, string])[] = [
  [FileFormat.ICS, calendar(...EVENT), 'ok'],
  [FileFormat.ICS, calendar(), EMPTY],
  [FileFormat.ICS, calendar(...EVENT.slice(0, -1)), CORRUPT],
  [FileFormat.ICS, calendar(...EVENT.filter((line) => !line.startsWith('UID'))), CORRUPT],
  [FileFormat.ICS, calendar(...EVENT, 'a sentence with no name'), CORRUPT],
  [FileFormat.ICS, calendar(...EVENT).slice(0, -20), CORRUPT],
  [FileFormat.ICS, 'Here is your calendar', TYPE_MISMATCH],
  [FileFormat.VCF, card('FN:Ada', 'TEL;TYPE=CELL:+20 1', 'END:VCARD'), 'ok'],
  [FileFormat.VCF, card('TEL:+20 1', 'END:VCARD'), CORRUPT],
  [FileFormat.VCF, card('FN:Ada'), CORRUPT],
  [FileFormat.SRT, '1\n00:00:00,000 --> 00:00:01,500\nمرحبا\n', 'ok'],
  [FileFormat.SRT, '1\n00:00:02,000 --> 00:00:01,500\nback in time\n', CORRUPT],
  [FileFormat.SRT, '1\n00:00:00.000 --> 00:00:01.500\nwrong mark\n', CORRUPT],
  [FileFormat.SRT, '1\n00:00:00,000 --> soon\nx\n', CORRUPT],
  [FileFormat.SRT, '1\n00:00:00,000 --> 00:00:01,500\n\n', EMPTY],
  [FileFormat.SRT, 'plain words', TYPE_MISMATCH],
  [FileFormat.VTT, 'WEBVTT\n\n00:01.000 --> 00:02.000 align:start\nHi\n', 'ok'],
  [FileFormat.VTT, 'WEBVTT\n\nNOTE nothing here\n', EMPTY],
  [FileFormat.VTT, '1\n00:00:01,000 --> 00:00:02,000\nHi\n', TYPE_MISMATCH],
  [FileFormat.IPYNB, notebook({ cells: [{ cell_type: 'code', source: ['a = 1\n', 'a'] }] }), 'ok'],
  [FileFormat.IPYNB, notebook({ cells: [] }), EMPTY],
  [FileFormat.IPYNB, notebook({ cells: [{ cell_type: 'prose', source: 'x' }] }), CORRUPT],
  [FileFormat.IPYNB, notebook({ cells: 'x' }), CORRUPT],
  [FileFormat.IPYNB, '{"a":', CORRUPT],
  [FileFormat.TEX, tex(String.raw`100\% \{sure\}`), 'ok'],
  [FileFormat.TEX, tex(String.raw`\begin{itemize}\item x`), CORRUPT],
  [FileFormat.TEX, tex('{open'), CORRUPT],
  [FileFormat.TEX, tex(''), EMPTY],
  [FileFormat.TEX, 'only words', TYPE_MISMATCH],
  [FileFormat.RTF, String.raw`{\rtf1\ansi{\fonttbl{\f0 Noto;}}\pard \u1605?\'e9 hi\par}`, 'ok'],
  [FileFormat.RTF, String.raw`{\rtf1\ansi{\fonttbl{\f0 Noto;}}\pard \par}`, EMPTY],
  [FileFormat.RTF, String.raw`{\rtf1\ansi\pard hi`, CORRUPT],
  [FileFormat.RTF, String.raw`{\rtf1\pard hi} trailing`, CORRUPT],
  [FileFormat.YAML, '- name: Ada\n- name: Bo\n', 'ok'],
  [FileFormat.YAML, 'a: [1, 2\nb: }', CORRUPT],
  [FileFormat.XML, '<?xml version="1.0"?>\n<rows><row>1</row></rows>\n', 'ok'],
  [FileFormat.XML, '<rows><row></rows>', CORRUPT],
  [FileFormat.XML, '<!DOCTYPE a [<!ENTITY b "c">]><a>&b;</a>', CORRUPT],
  [FileFormat.XML, 'no tags at all', TYPE_MISMATCH],
  [FileFormat.TOML, 'name = "Ada"\n', 'ok'],
  [FileFormat.TOML, 'name = ', CORRUPT],
  [FileFormat.TOML, '# nothing\n', EMPTY],
  [FileFormat.TSV, 'name\tnote\r\nAda\t"a\ttab"\r\n', 'ok'],
  [FileFormat.TSV, 'name\tnote\r\nAda\r\n', CORRUPT],
  [
    FileFormat.SQL,
    `CREATE TABLE "a;""b" ("x" TEXT);\nINSERT INTO "a" VALUES ('it''s; (');\n-- done`,
    'ok',
  ],
  [FileFormat.SQL, `INSERT INTO a VALUES ('open`, CORRUPT],
  [FileFormat.SQL, 'INSERT INTO a VALUES (1;', CORRUPT],
  [FileFormat.SQL, 'CREATE TABLE a (b TEXT)', CORRUPT],
  [FileFormat.SQL, '-- nothing', EMPTY],
  [FileFormat.SVG, svg('<text x="1">once = 3 &amp; more</text>'), 'ok'],
  [FileFormat.SVG, svg('<defs><path id="a" d="M0 0"/></defs><use xlink:href="#a"/>'), 'ok'],
  [FileFormat.SVG, svg('<rect fill="url(#g)"/>'), 'ok'],
  [FileFormat.SVG, svg('<defs/>'), EMPTY],
  [FileFormat.SVG, svg('<rect>'), CORRUPT],
  [FileFormat.SVG, '<html><body>x</body></html>', TYPE_MISMATCH],
];

describe('text formats', () => {
  it.each(cases)('%s %j is %s', async (format, content, wanted) => {
    expect(await reason(content, format)).toBe(wanted);
  });

  it.each([
    '<script>alert(1)</script>',
    '<foreignObject><p>x</p></foreignObject>',
    '<rect onclick="go()"/>',
    '<a href="java&#10;script:go()"><rect/></a>',
    '<image href="https://example.com/a.png"/>',
    '<image xlink:href="data:image/svg+xml;base64,PHN2Zy8+"/>',
    '<rect style="fill:url(https://example.com/a)"/>',
    '<rect style="fill:u&#114;l(https://example.com/a)"/>',
    String.raw`<rect style="fill:\75rl(https://example.com/a)"/>`,
    '<?xml-stylesheet href="https://example.com/a.css"?><rect/>',
    '<style>@import "https://example.com/a.css";</style><rect/>',
  ])('a drawing that could act is refused: %s', async (inside) => {
    expect(await verify(svg(inside), FileFormat.SVG)).toMatchObject({
      errorParams: { check: CORRUPT, reason: 'active_content' },
    });
  });

  it('counts the rows of the tables it reads back', async () => {
    expect(await verify('a\tb\r\n1\t2\r\n', FileFormat.TSV)).toMatchObject({
      facts: { rows: 2, columns: 2 },
    });
  });
});

describe('packages', () => {
  const ODF = 'urn:oasis:names:tc:opendocument:xmlns';
  const odf = (kind: string, body: string): Record<string, string> => ({
    mimetype: `application/vnd.oasis.opendocument.${kind}`,
    'content.xml': `<office:document-content xmlns:office="${ODF}:office:1.0"><office:body><office:${kind}>${body}</office:${kind}></office:body></office:document-content>`,
    'META-INF/manifest.xml': '<manifest:manifest/>',
  });
  const book = (chapter: string): Record<string, string> => ({
    mimetype: 'application/epub+zip',
    'META-INF/container.xml':
      '<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>',
    'OEBPS/content.opf':
      '<package><manifest><item id="nav" href="nav.xhtml" properties="nav"/><item id="a" href="text/a%20b.xhtml"/></manifest><spine><itemref idref="a"/></spine></package>',
    'OEBPS/nav.xhtml': '<!DOCTYPE html>\n<html><body><nav/></body></html>',
    'OEBPS/text/a b.xhtml': `<!DOCTYPE html>\n<html><head><title>t</title></head><body>${chapter}</body></html>`,
  });
  const without = (files: Record<string, string>, name: string): Record<string, string> =>
    Object.fromEntries(Object.entries(files).filter(([key]) => key !== name));

  it('reads the text of an ODT, a sheet and a book', async () => {
    const letter = odf('text', '<text:p>مرحبا<text:tab/>بك</text:p>');
    expect(await verify(await zipOf(letter, 'STORE'), FileFormat.ODT)).toMatchObject({
      facts: { text: 'مرحبا بك' },
    });
    const cell =
      '<table:table-cell office:value-type="string"><text:p>a</text:p></table:table-cell>';
    const row = `<table:table-row>${cell}${cell}</table:table-row>`;
    const sheet = odf('spreadsheet', `<table:table table:name="x">${row}${row}</table:table>`);
    expect(await verify(await zipOf(sheet, 'STORE'), FileFormat.ODS)).toMatchObject({
      facts: { rows: 2, columns: 2, sheets: 1 },
    });
    expect(await verify(await zipOf(book('<p>One</p>'), 'STORE'), FileFormat.EPUB)).toMatchObject({
      facts: { text: 'One' },
    });
  });

  it('refuses a package with a missing part, a hidden type or nothing inside', async () => {
    const check = async (files: Record<string, string>, format: FileFormat): Promise<string> =>
      reason(await zipOf(files, 'STORE'), format);
    const letter = odf('text', '<text:p>x</text:p>');
    expect(await check(odf('text', '<text:p/>'), FileFormat.ODT)).toBe(EMPTY);
    expect(await check(without(letter, 'META-INF/manifest.xml'), FileFormat.ODT)).toBe(CORRUPT);
    expect(await check(letter, FileFormat.ODS)).toBe(TYPE_MISMATCH);
    expect(await reason(await zipOf(letter), FileFormat.ODT)).toBe(TYPE_MISMATCH);
    expect(await check(book(''), FileFormat.EPUB)).toBe(EMPTY);
    expect(await check(book('<p>open'), FileFormat.EPUB)).toBe(CORRUPT);
    const full = book('<p>One</p>');
    expect(await check(without(full, 'OEBPS/text/a b.xhtml'), FileFormat.EPUB)).toBe(CORRUPT);
    expect(await check(without(full, 'OEBPS/nav.xhtml'), FileFormat.EPUB)).toBe(CORRUPT);
  });
});

describe('binary tables and meshes', () => {
  const table = (): Buffer =>
    Buffer.from(
      parquetWriteBuffer({
        columnData: [
          { name: 'a', data: ['x', 'y'], type: 'STRING' },
          { name: 'b', data: [1, 2], type: 'DOUBLE' },
        ],
      }),
    );

  it('reads the footer of a Parquet file', async () => {
    expect(await verify(table(), FileFormat.PARQUET)).toMatchObject({
      facts: { rows: 3, columns: 2 },
    });
    expect(await reason(table().subarray(0, 40), FileFormat.PARQUET)).toBe(CORRUPT);
    expect(await reason('words', FileFormat.PARQUET)).toBe(TYPE_MISMATCH);
    const gutted = Buffer.concat([table().subarray(0, 4), table().subarray(60)]);
    expect(await reason(gutted, FileFormat.PARQUET)).toBe(CORRUPT);
  });

  /** Triangles between the given corner coordinates, nine numbers each. */
  function stl(...corners: number[][]): Buffer {
    const bytes = Buffer.alloc(84 + corners.length * 50);
    bytes.writeUInt32LE(corners.length, 80);
    for (const [index, values] of corners.entries()) {
      for (const [at, value] of values.entries()) {
        bytes.writeFloatLE(value, 84 + index * 50 + 12 + at * 4);
      }
    }
    return bytes;
  }

  it('accepts a mesh that spans a volume and nothing less', async () => {
    const solid = stl([0, 0, 0, 1, 0, 0, 0, 1, 0], [0, 0, 0, 0, 0, 1, 1, 0, 0]);
    expect(await reason(solid, FileFormat.STL)).toBe('ok');
    expect(await reason(solid.subarray(0, -1), FileFormat.STL)).toBe(CORRUPT);
    expect(await reason(stl([0, 0, 0, 1, 0, 0, 0, 1, 0]), FileFormat.STL)).toBe(EMPTY);
    expect(await reason(stl([0, 0, 0, Number.NaN, 0, 0, 0, 1, 1]), FileFormat.STL)).toBe(CORRUPT);
    expect(await reason(stl(), FileFormat.STL)).toBe(EMPTY);
  });
});

it('every format the matrix can make has a verifier', () => {
  // Entries taken out of an archive and files behind a link are somebody's own, not made by us.
  const made = FILE_CAPABILITY_MATRIX.filter(
    ({ engine, ops }) =>
      engine !== FileEngineId.LINK &&
      (ops?.includes(FileOpType.ENTRIES) !== true || ops.includes(FileOpType.MERGE)),
  ).flatMap(({ outputs }) => outputs);
  const missing = [...new Set(made)].filter((format) => !(format in OUTPUT_VERIFIERS));
  expect(missing).toEqual([]);
});
