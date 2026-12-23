import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';

import { convertToCsv } from '../adapters/csv.adapter';
import { convertToDocx } from '../adapters/docx.adapter';
import { convertToHtml } from '../adapters/html.adapter';
import { convertToMarkdown } from '../adapters/md.adapter';
import { convertToPdf } from '../adapters/pdf.adapter';
import { convertToPptx } from '../adapters/pptx.adapter';
import { convertToTxt } from '../adapters/txt.adapter';
import { convertToXlsx } from '../adapters/xlsx.adapter';
import { FileRenderErrorCode } from '../enums/file-render-error-code.enum';
import type { DocumentMeta } from '../types/markdown-document.types';
import type { SheetSpec, SlideSpec } from '../types/office-document.types';
import {
  blockText,
  documentMeta,
  parseMarkdownDocument,
} from '../utilities/markdown-document.utility';
import { slidesFor } from '../utilities/pptx-deck.utility';
import { renderTypstDocument } from '../utilities/typst-document.utility';
import { sheetsFor } from '../utilities/xlsx-workbook.utility';

/**
 * What outside readers and drawn pages showed to be wrong (scripts/qa/file-studio/created-files),
 * pinned at the builders.
 */
const part = async (bytes: Buffer, path: string): Promise<string> =>
  (await (await JSZip.loadAsync(bytes)).file(path)?.async('string')) ?? '';
const docx = async (markdown: string): Promise<string> =>
  part(await convertToDocx(markdown), 'word/document.xml');
const paragraphOf = (xml: string, text: string): string =>
  xml.split('<w:p>').find((entry) => entry.includes(`>${text}<`)) ?? '';
const metaOf = (markdown: string): DocumentMeta =>
  documentMeta(parseMarkdownDocument(markdown), null);
const typst = (markdown: string): string =>
  renderTypstDocument(parseMarkdownDocument(markdown), metaOf(markdown));
const slides = (markdown: string): SlideSpec[] =>
  slidesFor(parseMarkdownDocument(markdown), metaOf(markdown));
const sheets = (markdown: string): SheetSpec[] =>
  sheetsFor(parseMarkdownDocument(markdown), metaOf(markdown));

type Build = (text: string) => Promise<Buffer>;
const DOCUMENTS: ReadonlyArray<readonly [string, Build]> = [
  ['docx', async (text) => convertToDocx(text)],
  ['pptx', async (text) => convertToPptx(text)],
  ['xlsx', async (text) => convertToXlsx(text)],
  ['pdf', async (text) => convertToPdf(text, null)],
  ['html', async (text) => convertToHtml(text)],
  ['md', async (text) => convertToMarkdown(text)],
];
const PLAIN: ReadonlyArray<readonly [string, Build]> = [
  ['csv', async (text) => convertToCsv(text)],
  ['txt', async (text) => convertToTxt(text)],
];
const EMPTY = { code: FileRenderErrorCode.EMPTY_CONTENT };

describe('a file nobody could read is never made', () => {
  it.each([...DOCUMENTS, ...PLAIN])('%s refuses text of invisible marks', async (_name, build) => {
    await expect(build('\u200B\u200F \uFEFF\n')).rejects.toMatchObject(EMPTY);
  });

  it.each(DOCUMENTS)('%s refuses Markdown that shows nothing', async (_name, build) => {
    await expect(build('---')).rejects.toMatchObject(EMPTY);
    await expect(build('#\n\n-\n\n![](picture.png)\n\n```\n\n```')).rejects.toMatchObject(EMPTY);
  });
});

describe('lines stay as they were written', () => {
  const text = (markdown: string): string[] => parseMarkdownDocument(markdown).map(blockText);

  it('keeps an address on its lines and joins a wrapped paragraph', () => {
    const wrapped =
      'A sentence that goes on for more than sixty letters before the writer wraps it';
    expect(text('Mona Adel\n12 Nile Street\nCairo')).toEqual(['Mona Adel\n12 Nile Street\nCairo']);
    expect(text(`${wrapped}\nand ends here.`)).toEqual([`${wrapped} and ends here.`]);
  });

  it('joins a wrapped Chinese line without a space', () => {
    const line = '销售额'.repeat(25);
    expect(text(`${line}\n增长`)).toEqual([`${line}增长`]);
  });

  it('breaks a line at <br> in a table cell, in every format', async () => {
    const table = '| Plan | Has |\n|---|---|\n| Free | Chat<br>Files<br/>Search |';
    expect(await docx(table)).not.toContain('&lt;br');
    expect(typst(table)).toContain('#"Chat"#linebreak()#"Files"#linebreak()#"Search"');
    expect(convertToHtml(table).toString()).toMatch(/Chat<br>\s*Files<br>\s*Search/u);
    expect(sheets(table)[0]?.rows[1]).toEqual(['Free', 'Chat\nFiles\nSearch']);
  });
});

describe('numbered steps', () => {
  const STEPS =
    '1. First\n\n   More about it.\n\n2. Second\n\nText between.\n\n3. Third\n4. Fourth';

  it('gives a number to the step only, and goes on from the number it was written with', async () => {
    const xml = await docx(STEPS);
    expect(paragraphOf(xml, 'First')).toContain('<w:numPr>');
    expect(paragraphOf(xml, 'More about it.')).not.toContain('<w:numPr>');
    expect(paragraphOf(xml, 'More about it.')).toContain('w:left="720"');
    const numbering = await part(await convertToDocx(STEPS), 'word/numbering.xml');
    expect(numbering).toContain('<w:start w:val="3"/>');
  });

  it('numbers a list in a slide too', async () => {
    const [slide] = slides(STEPS);
    expect(slide?.lines.map(({ number, continues }) => [number, continues])).toEqual([
      [1, false],
      [1, true],
      [2, false],
      [null, false],
      [3, false],
      [4, false],
    ]);
    const xml = await part(await convertToPptx(STEPS), 'ppt/slides/slide2.xml');
    expect(xml).toContain('startAt="3"');
  });
});

describe('two directions in one document', () => {
  const ARABIC = '# دليل البرمجة\n\nلغة سهلة التعلم.\n\nThis part is in English.';

  it('lays an English paragraph of an Arabic document out left to right', async () => {
    const xml = await docx(ARABIC);
    expect(paragraphOf(xml, 'This part is in English.')).toContain('<w:bidi w:val="false"/>');
    expect(paragraphOf(xml, 'لغة سهلة التعلم.')).toContain('<w:bidi/>');
    expect(typst(ARABIC)).toContain('#set text(dir: ltr)');
    expect(convertToHtml(ARABIC).toString()).toContain('<p dir="ltr">This part');
  });

  it('does not let a command decide the direction of a step', async () => {
    const step = 'شغّل `python main.py --verbose`';
    expect(metaOf(step).rtl).toBe(true);
    expect(await docx(step)).toContain('<w:bidi/>');
  });

  it('keeps a number on the side of its column in a right-to-left web table', () => {
    const page = convertToHtml('| المدينة | الدخل |\n|---|---|\n| القاهرة | -5 |').toString();
    expect(page).toContain('<td dir="ltr">-5</td>');
    expect(page).toContain('text-align: -webkit-match-parent');
  });
});

describe('fonts and signs', () => {
  it.each([
    ['ja', 'Noto Sans CJK JP', '四半期の売上レポートです。'],
    ['ur', 'Noto Nastaliq Urdu', 'یہ سہ ماہی رپورٹ ہے۔'],
  ])('puts the %s font right after the Latin one', (language, font, text) => {
    expect(metaOf(text).language).toBe(language);
    expect(typst(text)).toContain(`font: ("Noto Sans", "${font}"`);
  });

  it('names the language, so Word and the browser pick its letters', async () => {
    const styles = await part(await convertToDocx('季度销售报告'), 'word/styles.xml');
    expect(styles).toContain('w:eastAsia="zh-CN"');
    expect(convertToHtml('รายงานยอดขาย').toString()).toContain('<html lang="th"');
  });

  it('draws mathematical operators in a font that has them', async () => {
    expect(typst('a ≠ b')).toContain('set text(font: ("Noto Sans Math"');
    expect(typst('plain text')).not.toContain('#show regex');
    expect(typst('a ≠ b, 5 − 3 ≤ 4')).toContain('\\\\u2200');
    expect((await convertToPdf('a ≠ b', null)).subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('gives every line the same height, but for the tall Urdu script', () => {
    expect(typst('Launch 🚀')).toContain('top-edge: 0.72em');
    expect(typst('یہ سہ ماہی رپورٹ ہے۔')).not.toContain('top-edge');
  });
});

describe('wide tables', () => {
  const names = Array.from({ length: 14 }, (_, index) => `Measure${String(index + 1)}`);
  const WIDE = `| ${names.join(' | ')} |\n|${'---|'.repeat(14)}\n| ${names.join(' | ')} |`;

  it('turns the page and prints smaller instead of running off it', async () => {
    expect(typst(WIDE)).toContain('flipped: true');
    expect(typst(WIDE)).toContain('#set text(size: 6pt)');
    expect(await docx(WIDE)).toContain('w:orient="landscape"');
    expect(typst('| a | b |\n|---|---|\n| 1 | 2 |')).toContain('flipped: false');
  });
});

describe('slides hold what is put on them', () => {
  it('splits text, code and table rows that are taller than a slide, and drops nothing', () => {
    const long = 'word '.repeat(600).trim();
    const text = slides(`# T\n\n## Long\n\n${long}`);
    expect(text.length).toBeGreaterThan(1);
    expect(
      text
        .flatMap((slide) => slide.lines.map((line) => line.text))
        .join(' ')
        .replaceAll(/\s+/gu, ' '),
    ).toBe(long);
    const table = slides(`# T\n\n## Table\n\n| a | b |\n|---|---|\n| ${long} | x |\n| 2 | y |`);
    expect(table.length).toBeGreaterThan(1);
    expect(table.every((slide) => slide.table?.[0]?.join() === 'a,b')).toBe(true);
    expect(
      table
        .flatMap((slide) => slide.table ?? [])
        .flat()
        .join(' '),
    ).toContain('y');
  });

  it('keeps a table and code inside a list', () => {
    const deck = slides('# T\n\n## Steps\n\n1. Run it:\n\n   ```sh\n   npm start\n   ```');
    expect(deck.map((slide) => slide.code)).toEqual([null, 'npm start']);
  });
});

describe('spreadsheets', () => {
  it('keeps the text beside the tables on a last sheet', () => {
    const book = sheets(
      '# Budget\n\nOne month.\n\n## Costs\n\n| Item | Cost |\n|---|---|\n| Rent | 9 |\n\n## Notes\n\n- Tax is not included',
    );
    expect(book.map((sheet) => sheet.name)).toEqual(['Costs', 'Budget']);
    expect(book[1]?.rows).toEqual([['Notes'], ['\u2022 Tax is not included']]);
  });

  it('gives a cell with several lines a row that shows them', async () => {
    const book = await convertToXlsx('| a | b |\n|---|---|\n| 1<br>2<br>3 | x |\n| 4 | y |');
    const sheet = await part(book, 'xl/worksheets/sheet1.xml');
    expect(sheet).toContain('<row r="2" ht="45">');
    expect(sheet).toContain('<row r="3">');
    const styles = await part(book, 'xl/styles.xml');
    expect(styles.match(/<alignment vertical="top"/gu)).toHaveLength(4);
  });

  it('reads bare CSV as cells, with short rows filled up', async () => {
    const csv = 'name,phone,city\nMona,0100,Cairo\nOmar,0111\n';
    const sheet = await part(await convertToXlsx(csv), 'xl/worksheets/sheet1.xml');
    expect(sheet).toContain('r="C1"');
    expect(convertToCsv(csv).toString()).toBe('name,phone,city\nMona,0100,Cairo\nOmar,0111,\n');
  });

  it('puts every table of the answer in the one CSV', () => {
    const table = (name: string): string => `| Name |\n|---|\n| ${name} |`;
    expect(convertToCsv(`${table('Mona')}\n\n${table('Omar')}`).toString()).toBe(
      'Name\nMona\nOmar\n',
    );
  });
});
