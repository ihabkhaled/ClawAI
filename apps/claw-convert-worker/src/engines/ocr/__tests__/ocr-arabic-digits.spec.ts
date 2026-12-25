import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';

import { DIGIT_TOKENS, RULED, WHITE } from '../ocr.constants';
import {
  agreed,
  numberText,
  readArabicNumbers,
  sameNumber,
  withDoubts,
} from '../ocr-arabic-digits.utility';
import { inkPieces, textLines } from '../ocr-ink.utility';
import { cellName, cellsToCheck, reportOf, wordsToCheck } from '../ocr-report.utility';
import { buildTable } from '../ocr-table.utility';
import { digitPicture, writeWithout } from '../ocr-table-image.utility';
import { defaultOcrSettings } from '../index';
import type { OcrDigitReading, OcrGrayPicture, OcrTableCell, OcrWord } from '../ocr.types';
import { cpuMs } from '../../../core/__tests__/cpu-time.fixtures';

const directories: string[] = [];
afterEach(async () => {
  await Promise.all(directories.splice(0).map((at) => rm(at, { recursive: true, force: true })));
});

const tokens = (text: string, share = 1): OcrDigitReading['tokens'] =>
  [...text].map((one, index) => ({ text: one, share, left: index, right: index + 1 }));
const reading = (text: string, confidence: number): OcrDigitReading => ({
  tokens: tokens(text),
  confidence,
});
const word = (text: string, left: number, top: number, more: Partial<OcrWord> = {}): OcrWord => ({
  ...{ text, left, top, width: 40, height: 20, confidence: 95 },
  ...more,
});
/** Black boxes on white. */
function picture(boxes: readonly (readonly [number, number, number, number])[]): OcrGrayPicture {
  const [width, height] = [400, 200];
  const data = Buffer.alloc(width * height, 255);
  for (const [left, top, wide, high] of boxes) {
    for (let y = top; y < top + high; y += 1) {
      data.fill(0, y * width + left, y * width + left + wide);
    }
  }
  return { data, width, height };
}

/** Strokes stand for ١ (one), a V for ٧ (seven) and a roof for ٨ (eight): no font is the same on every machine. */
async function drawn(rows: readonly (readonly string[])[]): Promise<string> {
  const stroke = (outline: string): string =>
    `<path d="${outline}" stroke="#000" stroke-width="5" fill="none"/>`;
  const shape = (digit: string, x: number, y: number): string => {
    const [left, top, bottom] = [String(x), String(y), String(y + 40)];
    if (digit === '1') {
      return stroke(`M${String(x + 8)} ${top}l0 40`);
    }
    return stroke(
      digit === '7' ? `M${left} ${top}l12 40l12 -40` : `M${left} ${bottom}l12 -40l12 40`,
    );
  };
  const body = rows
    .flatMap((row, line) =>
      row.flatMap((cell, column) =>
        [...cell].map((digit, index) =>
          shape(digit, 60 + column * 300 + index * 36, 40 + line * 90),
        ),
      ),
    )
    .join('');
  const directory = await mkdtemp(path.join(tmpdir(), 'claw-ocr-digits-'));
  directories.push(directory);
  const file = path.join(directory, 'page.png');
  await sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="${String(rows.length * 90 + 60)}"><rect width="100%" height="100%" fill="#fff"/>${body}</svg>`,
    ),
  )
    .png()
    .toFile(file);
  return file;
}

describe('ink on a page', () => {
  it('joins what touches and keeps what does not', () => {
    const pieces = inkPieces(
      picture([
        [10, 10, 5, 30],
        [15, 35, 20, 5],
        [60, 10, 5, 30],
      ]),
      160,
    );
    expect(pieces).toEqual([
      { left: 10, right: 35, top: 10, bottom: 40 },
      { left: 60, right: 65, top: 10, bottom: 40 },
    ]);
  });

  it('cuts a row at wide gaps, and never puts a small mark on a line of its own', () => {
    const lines = textLines(
      picture([
        [10, 10, 8, 30],
        [24, 34, 5, 5],
        [34, 10, 8, 30],
        [200, 10, 8, 30],
        [10, 100, 8, 30],
      ]),
    );
    expect(lines.map(({ left, right }) => [left, right])).toEqual([
      [10, 42],
      [200, 208],
      [10, 18],
    ]);
  });
});

it('cuts a page of noise into lines quickly', () => {
  const [width, height] = [2400, 3000];
  const data = Buffer.alloc(width * height, 255);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (y % 6 < 4 && x % 6 < 2) {
        data[y * width + x] = 0;
      }
    }
  }
  data.fill(0, 1500 * width, 1520 * width);
  const started = cpuMs();
  expect(textLines({ data, width, height }).length).toBeGreaterThan(0);
  expect(cpuMs() - started).toBeLessThan(5000);
});

describe('numbers in Arabic digits', () => {
  it('are doubtful as soon as two readers do not agree', () => {
    expect(agreed([reading('١٢', 0.99), reading('١٢', 0.97)]).confidence).toBe(0.97);
    expect(agreed([reading('١٢', 0.99), reading('١٣', 0.97)])).toMatchObject({
      tokens: [{ text: '١' }, { text: '٢' }],
      confidence: 0.495,
    });
    // Thousands or a decimal: the readers see the same digits and still do not know.
    const { tokens: open } = agreed([reading('١٬٢٣٤', 0.99), reading('١٫٢٣٤', 0.97)]);
    expect(numberText(open, false).isClear).toBe(false);
    // The same number in other glyphs, or with another mark, is no disagreement.
    expect(sameNumber('٤٥٫٥', '۴۵,۵')).toBe(true);
    expect(sameNumber('٤٥٫٥', '٤٥٥')).toBe(false);
  });

  it.each([
    ['١٢', '١٢', true],
    ['١٢.٥', '١٢٫٥', true],
    ['%٥٠', '٥٠٪', true],
    ['٥٠-', '-٥٠', true],
    ['١٬٢٣٤٬٥٦٧', '١٬٢٣٤٬٥٦٧', true],
    ['١.٢٣٤.٥٦٧', '١٬٢٣٤٬٥٦٧', true],
    ['١٬٢٣٤٫٥٠', '١٬٢٣٤٫٥٠', true],
    ['٢٠٢٤/٠٣/١٢', '٢٠٢٤/٠٣/١٢', true],
    ['١٢.٠٣.٢٠٢٤', '١٢.٠٣.٢٠٢٤', true],
    ['1,200.50', '1,200.50', true],
    // One mark, then two digits: a decimal, whatever the mark looks like.
    ['١٢٬٥٠', '١٢٫٥٠', true],
    // Groups that are none.
    ['١٢٣٤٬٥٦٧', '١٢٣٤٬٥٦٧', false],
    ['١٢٫', '١٢٫', false],
  ])('spells %s as %s', (printed, text, isClear) => {
    expect(numberText(tokens(printed), false)).toEqual({ text, isClear });
  });

  it('never decide alone between thousands and thousandths: one mark and three digits is doubtful', () => {
    // 3,922 and 3.922 differ by a factor of a thousand, and the two marks look alike in many fonts.
    expect(numberText(tokens('٣٬٩٢٢'), false).isClear).toBe(false);
    expect(numberText(tokens('٣٫٩٢٢'), false).isClear).toBe(false);
    expect(numberText(tokens('3,922'), false).isClear).toBe(false);
    expect(numberText(tokens('٣٬٩٢٢٬٠٠٠'), false).isClear).toBe(true);
    expect(numberText(tokens('٣٫٩٢'), false).isClear).toBe(true);
  });

  it('are written in the digits of the page', () => {
    expect(numberText(tokens('٤٥'), true).text).toBe('۴۵');
    expect(numberText(tokens('45'), true).text).toBe('45');
  });

  it('are found on a page, with their places, and are taken out of it for the words', async () => {
    const file = await drawn([
      ['17', '871'],
      ['78', '1'],
      ['187', '71'],
    ]);
    const page = await digitPicture(file);
    const { numbers, unsure } = await readArabicNumbers(page, {
      sureFrom: 50,
      until: Date.now() + 60_000,
    });
    expect(unsure).toEqual([]);
    expect(numbers.map(({ text }) => text)).toEqual(['١٧', '٨٧١', '٧٨', '١', '١٨٧', '٧١']);
    const rest = `${file}-words.png`;
    await writeWithout(file, numbers, rest);
    expect(textLines(await digitPicture(rest))).toEqual([]);
  });

  it('leave a page for the words with no ruling marker in it: those pixels are paper', async () => {
    const file = path.join(await mkdtemp(path.join(tmpdir(), 'claw-ocr-rest-')), 'page.png');
    directories.push(path.dirname(file));
    const data = Buffer.alloc(40 * 20, WHITE);
    data.fill(RULED, 5 * 40, 6 * 40);
    await sharp(data, { raw: { width: 40, height: 20, channels: 1 } })
      .png()
      .toFile(file);
    const rest = `${file}-words.png`;
    await writeWithout(file, [], rest);
    const { data: written } = await sharp(rest)
      .grayscale()
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect([...new Set(written)]).toEqual([WHITE]);
  });

  it('are left to the other reader when the time is over', async () => {
    const page = await digitPicture(await drawn([['17', '871']]));
    const found = await readArabicNumbers(page, { sureFrom: 50, until: 0 });
    expect(found.numbers).toEqual([]);
  });

  it('makes every number of the other reader doubtful on such a page', () => {
    const words = [word('ورق', 0, 0), word('£0', 100, 0), word('Vo', 200, 0)];
    const none = { numbers: [], unsure: [] };
    expect(withDoubts(words, none)).toEqual(words);
    const box = { left: 190, right: 260, top: 0, bottom: 20 };
    const doubtful = withDoubts(words, { numbers: [word('١٢', 300, 0)], unsure: [box] });
    expect(doubtful.map((one) => one.isDoubtful === true)).toEqual([false, true, true]);
  });
});

describe('what a user is told to check', () => {
  const settings = defaultOcrSettings();
  const table = buildTable([
    word('ورق', 300, 0),
    word('١٢', 0, 0, { isDoubtful: true }),
    word('دفتر', 300, 60, { confidence: 30 }),
    word('٤٥', 0, 60, { confidence: 30 }),
  ]);

  it('names cells as every sheet does', () => {
    expect(cellName(null, 0, 0)).toBe('A1');
    expect(cellName(null, 9, 25)).toBe('Z10');
    expect(cellName(null, 0, 26)).toBe('AA1');
    expect(cellName(1, 4, 701)).toBe('2!ZZ5');
  });

  it('names doubtful numbers, and no doubtful word', () => {
    expect(cellsToCheck([table], settings)).toEqual(['B1', 'B2']);
    expect(cellsToCheck([table, table], settings)).toEqual(['1!B1', '1!B2', '2!B1', '2!B2']);
  });

  it('doubts a cell where one number came out in pieces, as Arabic digits only', () => {
    const cellOf = (...texts: string[]): OcrTableCell | null | undefined =>
      buildTable([
        ...[word('ورق', 300, 0), word('دفتر', 300, 60), word('٣', 0, 60)],
        ...texts.map((text, index) => word(text, index * 50, 0)),
      ]).rows[0]?.at(1);
    expect(cellOf('١', '٨٠', '٦')?.isDoubtful).toBe(true);
    expect(cellOf('١٢')?.isDoubtful).toBe(false);
    expect(cellOf('Q3', '2024')?.isDoubtful).toBe(false);
  });

  it('counts all of them and names the first', () => {
    const words = Array.from({ length: 60 }, (_, index) =>
      word(String(index), 0, 0, { isDoubtful: true }),
    );
    const pages = [{ page: 1, confidence: 90, text: 'x', words }];
    const { numbersToCheck } = reportOf(pages, wordsToCheck(pages), settings);
    expect(numbersToCheck?.count).toBe(60);
    expect(numbersToCheck?.places).toHaveLength(40);
    expect(reportOf(pages, [], settings)).not.toHaveProperty('numbersToCheck');
  });
});

it('has one name for every answer of the digit reader', () => {
  expect(new Set(DIGIT_TOKENS).size).toBe(36);
});
