import { ocrLanguageSettings } from '@claw/shared-convert';
import { describe, expect, it } from 'vitest';

import { readingOrder } from '../../../core/text/poppler-text.utility';
import { defaultOcrSettings } from '../index';
import { cleanPaper } from '../ocr-light.utility';
import { rasterDpi } from '../ocr-pdf.utility';
import { parseOsd } from '../ocr-recognize.utility';
import { buildTable } from '../ocr-table.utility';
import { cleanText, isRightToLeft } from '../ocr-text.utility';
import { meanConfidence, parseTsv } from '../ocr-tsv.utility';
import { tsvOf } from './fake-tools';
import { cpuMs } from '../../../core/__tests__/cpu-time.fixtures';

const word = (text: string, left: number, top: number) => ({
  text,
  left,
  top,
  width: 40,
  height: 20,
  confidence: 90,
});

describe('ocr text', () => {
  it('removes spaces inside Chinese, Japanese and Thai, keeps them elsewhere', () => {
    expect(cleanText('扫 描 件 里 的 字')).toBe('扫描件里的字');
    expect(cleanText('こ ん に ち は')).toBe('こんにちは');
    expect(cleanText('Hello world\u0000\u000C\n\n\n\nصورة الكلام')).toBe(
      'Hello world\n\nصورة الكلام',
    );
  });

  it('drops blanks at the end of a line, and stays quick on very many inside one', () => {
    expect(cleanText('a \t \nb  c  ')).toBe('a\nb  c');
    const long = `a\u202A${' '.repeat(200_000)}b`;
    const started = cpuMs();
    expect(cleanText(long)).toBe(long);
    expect(readingOrder(long)).toBe(long.replace('\u202A', ''));
    expect(cpuMs() - started).toBeLessThan(4000);
  });

  it('knows right-to-left text', () => {
    expect(isRightToLeft('الفاتورة 2024')).toBe(true);
    expect(isRightToLeft('Invoice 2024')).toBe(false);
    expect(isRightToLeft('2024')).toBe(false);
    expect(isRightToLeft('Rent ١٢٣٤٥')).toBe(false);
  });
});

describe('ocr tool output', () => {
  it('reads words and ignores broken lines', () => {
    const words = parseTsv(`${tsvOf([{ text: 'ab' }, { text: 'c', confidence: -1 }])}\n5\tbroken`);
    expect(words).toHaveLength(1);
    expect(meanConfidence(words)).toBe(95);
    expect(meanConfidence([])).toBe(0);
  });

  it('turns only a confident orientation', () => {
    expect(parseOsd('Rotate: 90\nOrientation confidence: 9.1\nScript: Latin\n').rotate).toBe(90);
    expect(parseOsd('Rotate: 90\nOrientation confidence: 0.3\n').rotate).toBe(0);
    expect(parseOsd('nonsense')).toEqual({ script: '', confidence: 0, rotate: 0 });
  });
});

describe('ocr table and limits', () => {
  it('drops what is left of a ruling or of its erased edge, a lone colon among it', () => {
    const table = buildTable([
      word('a', 0, 0),
      word(':', 100, 0),
      word('|', 150, 0),
      word('b', 200, 0),
      word('c', 0, 40),
      word('d', 200, 40),
    ]);
    expect(table.rows.map((row) => row.map((cell) => cell?.text ?? null))).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
  });

  it('keeps a title out of the columns and leaves missing cells empty', () => {
    const table = buildTable([
      { ...word('Report', 0, 0), width: 400 },
      word('a', 0, 40),
      word('b', 200, 40),
      word('c', 0, 80),
      word('d', 0, 120),
      word('e', 200, 120),
    ]);
    expect(table.isTable).toBe(true);
    expect(table.rows.map((row) => row.map((cell) => cell?.text ?? null))).toEqual([
      ['Report', null],
      ['a', 'b'],
      ['c', null],
      ['d', 'e'],
    ]);
  });

  it('ignores what is left of the borders', () => {
    const table = buildTable([
      word('|', 0, 0),
      word('a', 60, 0),
      word('b', 300, 0),
      word('c', 60, 40),
      word('d', 300, 40),
      word('|', 0, 40),
    ]);
    expect(table.rows.map((row) => row.map((cell) => cell?.text))).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
  });

  it('orders a right-to-left table from the right', () => {
    const table = buildTable([
      word('السعر', 0, 0),
      word('الصنف', 200, 0),
      word('عشرة', 0, 40),
      word('شاي', 200, 40),
    ]);
    expect(table.rightToLeft).toBe(true);
    expect(table.rows[0]?.map((cell) => cell?.text)).toEqual(['الصنف', 'السعر']);
  });

  it('lowers the density of a large page and refuses an absurd one', () => {
    expect(rasterDpi(612, 792, 300, 40_000_000)).toBe(300);
    expect(rasterDpi(1684, 2384, 300, 40_000_000)).toBeLessThan(300);
    expect(() => rasterDpi(14_400, 14_400, 300, 40_000_000)).toThrow('LIMIT_EXCEEDED');
  });

  it('stays quick on a picture whose whole edge is small patches', () => {
    const width = 1600;
    const data = Buffer.from(
      Array.from({ length: width * width }, (_, index) =>
        (Math.floor((index % width) / 8) + Math.floor(index / width / 8)) % 2 === 0 ? 90 : 220,
      ),
    );
    const started = cpuMs();
    cleanPaper({ data, width, height: width });
    expect(cpuMs() - started).toBeLessThan(8000);
  });

  it('registers one switch per language', () => {
    expect(Object.keys(ocrLanguageSettings.settings)).toHaveLength(
      defaultOcrSettings().languages.size,
    );
  });
});
