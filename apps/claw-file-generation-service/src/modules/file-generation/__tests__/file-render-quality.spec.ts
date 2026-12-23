import { csvSafeCell } from '@claw/shared-types';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';

import { convertToCsv } from '../adapters/csv.adapter';
import { convertToDocx } from '../adapters/docx.adapter';
import { convertToHtml } from '../adapters/html.adapter';
import { convertToJson } from '../adapters/json.adapter';
import { convertToMarkdown } from '../adapters/md.adapter';
import { convertToPdf } from '../adapters/pdf.adapter';
import { convertToPptx } from '../adapters/pptx.adapter';
import { convertToTxt } from '../adapters/txt.adapter';
import { convertToXlsx } from '../adapters/xlsx.adapter';
import { convertToZip } from '../adapters/zip.adapter';
import { FileRenderErrorCode } from '../enums/file-render-error-code.enum';
import { cleanTitle, filenameBase } from '../utilities/file-identity.utility';
import { defaultFileRenderLimits } from '../utilities/file-render-limits.utility';
import { describeGenerationFailure } from '../utilities/generation-failure.utility';
import { columnDecimalMark, parseLocaleNumber } from '../utilities/locale-number.utility';
import {
  documentMeta,
  isRightToLeft,
  parseMarkdownDocument,
  rtlLanguage,
} from '../utilities/markdown-document.utility';
import { slidesFor } from '../utilities/pptx-deck.utility';
import { renderTypstDocument } from '../utilities/typst-document.utility';
import { bundleFiles, safeBundlePath } from '../utilities/zip-bundle.utility';

const limits = defaultFileRenderLimits();
const read = async (buffer: Buffer, path: string): Promise<string> =>
  (await (await JSZip.loadAsync(buffer)).file(path)?.async('string')) ?? '';
const slides = (markdown: string, overrides = {}) => {
  const blocks = parseMarkdownDocument(markdown);
  return slidesFor(blocks, documentMeta(blocks, null), { ...limits, ...overrides });
};
const bundle = (markdown: string) => bundleFiles(markdown, parseMarkdownDocument(markdown), limits);

describe('cut-off and empty content fails', () => {
  it.each([
    ['an open code block', '# T\n\n```js\nconst a = 1;\nfunction x() {'],
    ['a cut table row', '| a | b |\n|---|---|\n| 1 | 2 |\n| 3 | tot'],
  ])('refuses %s', async (_name, content) => {
    const expected = expect.objectContaining({ code: FileRenderErrorCode.CONTENT_TRUNCATED });
    expect(() => convertToMarkdown(content)).toThrow(expected);
    await expect(convertToPdf(content, null)).rejects.toThrow(expected);
    await expect(convertToDocx(content)).rejects.toThrow(expected);
    await expect(convertToPptx(content)).rejects.toThrow(expected);
    await expect(convertToXlsx(content)).rejects.toThrow(expected);
    await expect(convertToZip(content)).rejects.toThrow(expected);
  });

  it.each(['{"a": [1, 2', '[{"name": "x"},', '{"a": "unterminated'])(
    'refuses cut JSON %j',
    (json) => {
      expect(() => convertToJson(json)).toThrow(/cut off/u);
    },
  );

  it.each(['[1] See the reference below {', '{name} is a placeholder [', '{"ok": true}'])(
    'keeps %j, which is not cut JSON',
    (content) => {
      expect(() => convertToJson(content)).not.toThrow();
    },
  );

  it('refuses a CSV ending inside a quoted cell, but not one with a stray inch mark', () => {
    expect(() => convertToCsv('a,b\n1,"hello')).toThrow(/cut off/u);
    expect(() => convertToCsv('size,name\n5" pipe,x\n')).not.toThrow();
  });

  it('accepts a README that shows a code block inside a code block', () => {
    const nested = '```markdown\n# Run\n```bash\nnpm i\n```\n```\n\nDone.';
    expect(() => convertToMarkdown(nested)).not.toThrow();
  });

  it.each(['', '   \n\t ', '\n'])('refuses blank content %j for every text format', (blank) => {
    for (const convert of [convertToTxt, convertToCsv, convertToHtml, convertToJson]) {
      expect(() => convert(blank)).toThrow(expect.objectContaining({ code: 'EMPTY_CONTENT' }));
    }
  });

  it('can be switched off, and reports its own code', () => {
    const off = { ...limits, refuseTruncatedEnabled: false };
    expect(() => convertToMarkdown('```\ncode', off)).not.toThrow();
    let failure: unknown;
    try {
      convertToMarkdown('```\ncode');
    } catch (error: unknown) {
      failure = error;
    }
    expect(describeGenerationFailure(failure).code).toBe('CONTENT_TRUNCATED');
  });
});

describe('CSV encoding and locale numbers', () => {
  it.each(['اسم,سعر\nقلم,5', 'nom,prix\nété,5', '名前,値\n本,5'])('marks %j as UTF-8', (csv) => {
    expect(convertToCsv(csv).subarray(0, 3)).toEqual(Buffer.from([0xef, 0xbb, 0xbf]));
  });

  it('adds no mark to plain ASCII or when switched off, and never doubles one', () => {
    expect(convertToCsv('a,b\n1,2').toString()).toBe('a,b\n1,2\n');
    expect(convertToCsv('é,b\n1,2', { ...limits, csvBomEnabled: false }).toString()).toBe(
      'é,b\n1,2\n',
    );
    expect(convertToCsv('\uFEFFé,b\n1,2').toString()).toBe('\uFEFFé,b\n1,2\n');
  });

  it.each(['-12,5', '-1.234,56', '+5', '-1 234,5', '-١٢٫٥'])(
    'does not mistake %j for a formula',
    (value) => {
      expect(csvSafeCell(value)).toBe(value);
    },
  );

  it.each(['\u200F=1+1', '\u202E@SUM(A1)', '\uFF1D1+1', '-1+cmd', '=1,5'])(
    'still guards %j',
    (value) => {
      expect(csvSafeCell(value)).toBe(`'${value}`);
    },
  );

  it.each<[string, string | null, string | null]>([
    ['1.234,56', null, '1234.56'],
    ['1,234.56', null, '1234.56'],
    ['3,5', null, '3.5'],
    ['1,234,567', null, '1234567'],
    ['1,234', null, null],
    ['1,234', ',', '1.234'],
    ['1,234', '.', '1234'],
    ['١٬٢٣٤٫٥', null, '1234.5'],
    ['۱۲۳', null, '123'],
    ['007', null, null],
    ['+20 100 123 4567', null, null],
    ['192.168.1.1', null, null],
    ['1234567890123456789', null, null],
    ['12%', null, null],
    ['=1', null, null],
  ])('reads %j (mark %j) as %j', (value, mark, expected) => {
    expect(parseLocaleNumber(value, mark)).toBe(expected);
  });

  it('takes a column mark only when the column agrees', () => {
    expect(columnDecimalMark(['1.234', '3,5'])).toBe(',');
    expect(columnDecimalMark(['1,5', '1.5'])).toBeNull();
  });

  it('writes comma-decimal columns as numbers in XLSX', async () => {
    const xlsx = await convertToXlsx('| Item | Price |\n|---|---|\n| a | 1.234,5 |\n| b | 2.000 |');
    const sheet = await read(xlsx, 'xl/worksheets/sheet1.xml');
    expect(sheet).toContain('<v>1234.5</v>');
    expect(sheet).toContain('<v>2000</v>');
  });

  it('refuses more sheets than the cap instead of dropping tables', async () => {
    const tables = Array.from({ length: 3 }, () => '| a |\n|---|\n| 1 |').join('\n\ntext\n\n');
    await expect(
      convertToXlsx(tables, null, { ...limits, xlsxMaxSheets: 2 }),
    ).rejects.toMatchObject({
      message: expect.stringContaining('at most 2 sheets'),
      params: { limit: 2, got: 3, what: 'sheets' },
    });
  });
});

describe('ZIP caps and safe paths', () => {
  it.each([
    ['../../etc/passwd.py', null],
    ['..\\..\\evil.py', null],
    ['．．/evil.py', null],
    ['.\u202E./evil.py', null],
    ['a/.git/x.py', null],
    ['con.py', '_con.py'],
    ['dir/NUL.py', 'dir/_NUL.py'],
    ['src/تقرير.py', 'src/تقرير.py'],
    ['报告.py', '报告.py'],
    ['गणना.py', 'गणना.py'],
    ['ph\u202Egnp.py', 'phgnp.py'],
    [`${'a/'.repeat(4)}${'b'.repeat(80)}.py`, `${'a/'.repeat(4)}${'b'.repeat(80)}.py`],
  ])('%j becomes %j', (hint, expected) => {
    expect(safeBundlePath(hint)).toBe(expected);
  });

  it('refuses a path over the length setting', () => {
    expect(safeBundlePath(`${'a'.repeat(60)}.py`, 32)).toBeNull();
  });

  it('never puts a file where a folder is', () => {
    const paths = bundle('a.py\n\n```py\n1\n```\n\na.py/b.py\n\n```py\n2\n```').map((f) => f.path);
    expect(paths).toEqual(['README.md', 'a.py', 'snippet-2.py']);
  });

  it('keeps non-Latin names readable inside the zip, with no folder entries', async () => {
    const zip = await JSZip.loadAsync(await convertToZip('src/تقرير.py\n\n```py\n1\n```'));
    expect(Object.keys(zip.files)).toEqual(['README.md', 'src/تقرير.py']);
  });

  it.each([
    [{ zipMaxFiles: 2 }, 'at most 2 files', { limit: 2, got: 3, what: 'outputFiles' }],
    [{ zipMaxEntryBytes: 10 }, 'at most 10 bytes', { limit: 10, got: 50, what: 'bytes' }],
    [{ zipMaxTotalBytes: 30 }, 'at most 30 bytes together', { limit: 30, got: 80, what: 'bytes' }],
  ])('refuses the whole zip over %j, with the numbers', async (override, message, params) => {
    const markdown = '```py\nprint(1111111)\n```\n\n```py\nprint(2222222)\n```';
    await expect(convertToZip(markdown, { ...limits, ...override })).rejects.toMatchObject({
      message: expect.stringContaining(message),
      params,
    });
  });
});

describe('slides', () => {
  it('keeps heading-only slides', () => {
    const titles = slides('# Deck\n\n## Part one\n\n## Point\n\ntext\n\n## Thank you').map(
      (slide) => slide.title,
    );
    expect(titles).toEqual(['Part one', 'Point', 'Thank you']);
  });

  it('gives a table under a heading one slide, and splits long tables with the header', () => {
    const rows = Array.from({ length: 5 }, (_, i) => `| ${String(i)} |`).join('\n');
    const parts = slides(`# D\n\n## T\n\n| h |\n|---|\n${rows}`, { deckMaxTableRowsPerSlide: 3 });
    expect(parts.map((part) => part.title)).toEqual(['T', 'T (2)']);
    expect(parts[1]?.table).toEqual([['h'], ['3'], ['4']]);
  });

  it('splits a long paragraph without losing a word', () => {
    const words = Array.from({ length: 100 }, (_, i) => `w${String(i)}`).join(' ');
    const parts = slides(`# D\n\n## T\n\n${words}`, { deckMaxCharsPerSlide: 100 });
    expect(parts.length).toBeGreaterThan(2);
    expect(parts.flatMap((part) => part.lines.map((line) => line.text)).join(' ')).toBe(words);
  });

  it('refuses a deck over the slide cap', async () => {
    const markdown = '# D\n\n## a\n\n## b\n\n## c';
    await expect(
      convertToPptx(markdown, null, { ...limits, deckMaxSlides: 3 }),
    ).rejects.toMatchObject({
      message: expect.stringContaining('at most 3 slides'),
      params: { limit: 3, got: 4, what: 'slides' },
    });
  });
});

describe('right-to-left', () => {
  it.each<[string, boolean]>([
    ['iPhone 16 بهترین گوشی امسال است و دوربین عالی دارد', true],
    ['דוח מכירות PDF לשנה הנוכחית', true],
    ['The word مرحبا means hello in Arabic', false],
    ['انظر https://example.com/a/very/long/address/indeed/yes', true],
    ['١٢٣ 456', false],
    ['', false],
  ])('%j → %j', (text, expected) => {
    expect(isRightToLeft(text)).toBe(expected);
  });

  it.each<[string, string | null]>([
    ['مرحبا بالعالم', 'ar'],
    ['پچ گزارش فروش', 'fa'],
    ['یہ ایک اچھی رپورٹ ہے', 'ur'],
    ['שלום עולם', 'he'],
    ['hello', null],
  ])('names the language of %j as %j', (text, expected) => {
    expect(rtlLanguage(text)).toBe(expected);
  });

  it('tags HTML, and gives English blocks and code their own direction', () => {
    const html = convertToHtml(
      '# گزارش فروش سالانه پچ\n\nAn English note\n\n```\nx=1\n```',
    ).toString();
    expect(html).toContain('<html lang="fa" dir="rtl">');
    expect(html).toContain('<p dir="ltr">An English note</p>');
    expect(html).toContain('<h1 dir="rtl">');
  });

  it('uses Nastaliq for Urdu PDFs and still compiles', async () => {
    const blocks = parseMarkdownDocument('یہ ایک اچھی رپورٹ ہے\n\nEnglish');
    const source = renderTypstDocument(blocks, documentMeta(blocks, null));
    expect(source).toContain('"Noto Nastaliq Urdu"');
    expect(source).toContain('lang: "ur"');
    expect((await convertToPdf('یہ ایک رپورٹ ہے', null)).subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('lays an Arabic table right to left in DOCX', async () => {
    const docx = await convertToDocx('| الاسم | السعر |\n|---|---|\n| قلم | 5 |');
    expect(await read(docx, 'word/document.xml')).toContain('bidiVisual');
  });
});

describe('names cannot read backwards', () => {
  it('drops bidi controls from titles and filenames', () => {
    expect(cleanTitle('photo\u202Egpj.exe')).not.toContain('\u202E');
    expect(filenameBase('a\u2066b\u2069c\u200F')).toBe('a b c');
  });
});
