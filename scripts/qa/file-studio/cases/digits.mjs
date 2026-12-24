/**
 * How well photographed tables with Arabic and Persian digits are read: right, wrong and on the list
 * of cells to check, wrong and NOT on it. The image is ocr-digits/Dockerfile (more fonts).
 * `run-worker-cases.mjs digits --image fsocr-worker --out <dir>` writes every cell to digits.json.
 */
import { readFile, writeFile } from 'node:fs/promises';

import {
  conditions,
  drawTable,
  drawText,
  photoOf,
  tableOf,
  textOf,
} from '../ocr-digits/pictures.mjs';

// The last five are Microsoft's: used when the image happens to have them, never needed.
const FONTS = [
  ...['Noto Naskh Arabic', 'Noto Sans Arabic', 'Amiri', 'KacstOne', 'DejaVu Sans', 'Nazli'],
  ...['Scheherazade', 'Thabit', 'Arial', 'Times New Roman', 'Tahoma', 'Segoe UI', 'Courier New'],
];
const SHOTS = [
  ...conditions.map((condition) => ({ condition, size: 40 })),
  { condition: 'clean', size: 26 },
  { condition: 'clean', size: 18 },
  { condition: 'phone', size: 26 },
];

/** Western digits, one spelling of every mark, the percent sign last. */
function plain(value) {
  const text = String(value ?? '')
    .normalize('NFKC')
    .replaceAll(/[\p{Bidi_Control}\s]/gu, '')
    .replaceAll(/[٠-٩۰-۹]/gu, (digit) => String(digit.codePointAt(0) & 0xf))
    .replaceAll('٫', '.')
    .replaceAll('٬', ',')
    .replaceAll('٪', '%');
  return text.startsWith('%') ? `${text.slice(1)}%` : text;
}

function isSame(got, want) {
  if (typeof got === 'number') return got === Number(want.replaceAll(',', ''));
  return plain(got) === want;
}

/** The cheapest pairing of two lists in order; what has no partner is paired with null. */
function pairs(left, right, costOf, alone) {
  const best = Array.from({ length: left.length + 1 }, () => new Array(right.length + 1).fill(0));
  for (let a = left.length; a >= 0; a -= 1)
    for (let b = right.length; b >= 0; b -= 1) {
      if (a === left.length) best[a][b] = (right.length - b) * alone;
      else if (b === right.length) best[a][b] = (left.length - a) * alone;
      else
        best[a][b] = Math.min(
          costOf(left[a], right[b]) + best[a + 1][b + 1],
          alone + best[a + 1][b],
          alone + best[a][b + 1],
        );
    }
  const found = [];
  let [a, b] = [0, 0];
  while (a < left.length || b < right.length) {
    const both = a < left.length && b < right.length;
    if (both && best[a][b] === costOf(left[a], right[b]) + best[a + 1][b + 1]) {
      found.push([a, b]);
      [a, b] = [a + 1, b + 1];
    } else if (a < left.length && best[a][b] === alone + best[a + 1][b]) {
      found.push([a, null]);
      a += 1;
    } else {
      found.push([null, b]);
      b += 1;
    }
  }
  return found;
}

const distance = (left, right) => {
  const count = { wrong: 0, missed: 0, extra: 0 };
  for (const [a, b] of pairs([...left], [...right], (x, y) => (x === y ? 0 : 1.5), 1)) {
    if (a === null) count.missed += 1;
    else if (b === null) count.extra += 1;
    else if (left[a] !== right[b]) count.wrong += 1;
  }
  return count;
};
const far = (left, right) => {
  const { wrong, missed, extra } = distance(plain(left), plain(right));
  return (wrong + missed + extra) / Math.max(1, plain(right).length);
};

const EMPTY = { cells: 0, right: 0, rightFlagged: 0, wrongFlagged: 0, wrongHidden: 0, lost: 0 };
const share = (part, whole) => `${((100 * part) / Math.max(1, whole)).toFixed(2)}%`;

export async function run(kit) {
  const { load, send, file, step, check, toolText } = kit;
  const sharp = load('sharp');
  const { readSheet } = load('read-excel-file/node');
  const installed = toolText('fc-list', [':charset=664', 'family']);
  const fonts = FONTS.filter((font) => installed.includes(font));
  const all = [];

  async function read(shot, seed) {
    const { cells, truth } = tableOf({ seed, digits: shot.digits, mixed: seed % 3 === 0 });
    const picture = await photoOf(sharp, drawTable({ cells, ...shot }), shot.condition);
    const reply = await send('ocr', [await file('digits.png', picture)], 'xlsx');
    if (!reply.ok) {
      const error = `${reply.errorCode} ${JSON.stringify(reply.errorParams ?? {})}`;
      return truth
        .flat()
        .flatMap((want) => (want === null ? [] : [{ ...shot, seed, want, error }]));
    }
    const at = reply.files[0].path;
    const got = await readSheet(at, 1);
    const listed = await readSheet(at, 'OCR').catch(() => []);
    const doubtful = new Set(listed.map(([where]) => String(where)));
    const found = [];
    const rowCost = (own, line) =>
      pairs(own, cells[line], far, 1).reduce(
        (sum, [a, b]) =>
          sum + (a === null || b === null ? 1 : Math.min(2, far(own[a], cells[line][b]))),
        0,
      );
    const lines = cells.map((_, line) => line);
    for (const [row, line] of pairs(got, lines, rowCost, cells[0].length)) {
      if (line === null) continue;
      const own = row === null ? [] : got[row];
      for (const [column, wanted] of pairs(own, cells[line], far, 1)) {
        const want = wanted === null ? null : truth[line][wanted];
        if (want === null) continue;
        const value = column === null ? null : own[column];
        const flagged = doubtful.has(
          `${String.fromCharCode(65 + (column ?? 0))}${String(row + 1)}`,
        );
        found.push({ ...shot, seed, want, value, flagged });
      }
    }
    return found;
  }

  /** Running text: a number is right when it stands in the text, and listed when the reply names it. */
  async function readText(shot, seed) {
    const { text, truth } = textOf({ seed, digits: shot.digits });
    const picture = await photoOf(sharp, drawText({ text, ...shot }), shot.condition);
    const reply = await send('ocr', [await file('page.png', picture)], shot.output);
    if (!reply.ok) return truth.map((want) => ({ ...shot, seed, want, error: reply.errorCode }));
    const at = reply.files[0].path;
    const got =
      shot.output === 'pdf'
        ? toolText('pdftotext', ['-layout', at, '-'])
        : await readFile(at, 'utf8');
    const listed = new Set((reply.info?.ocr?.numbersToCheck?.places ?? []).map(plain));
    const words = got.split(/[\s\p{Bidi_Control}]+/u).filter((word) => /\p{Nd}/u.test(word));
    // A PDF holds Arabic digits in the order they are printed or the other way round.
    const turned = (word) => [...word].reverse().join('');
    const nearer = (word, want) =>
      far(turned(word), want) < far(word, want) ? turned(word) : word;
    const isTurned = shot.output === 'pdf';
    const cost = (word, want) => (isTurned ? far(nearer(word, want), want) : far(word, want));
    return pairs(words, truth, cost, 1).flatMap(([word, wanted]) => {
      if (wanted === null) return [];
      const [want, read] = [truth[wanted], word === null ? null : words[word]];
      const value = isTurned && read !== null ? nearer(read, want) : read;
      const flagged =
        value !== null && [value, turned(value)].some((one) => listed.has(plain(one)));
      return [{ ...shot, seed, want, value, flagged }];
    });
  }

  const shots = fonts.flatMap((font) =>
    ['arabic', 'persian'].flatMap((digits) => [
      ...SHOTS.map((shot) => ({ font, digits, output: 'xlsx', ...shot })),
      ...['txt', 'pdf'].flatMap((output) =>
        ['clean', 'phone'].map((condition) => ({ font, digits, output, condition, size: 36 })),
      ),
    ]),
  );
  let next = 0;
  const work = async () => {
    while (next < shots.length) {
      const seed = next;
      next += 1;
      const shot = shots[seed];
      all.push(...(await (shot.output === 'xlsx' ? read : readText)(shot, seed + 1)));
    }
  };
  await Promise.all([work(), work()]);

  const group = (key) => {
    const groups = new Map();
    for (const cell of all) {
      const name = String(cell[key] ?? 'all');
      const sum = groups.get(name) ?? { ...EMPTY };
      sum.cells += 1;
      const lost = cell.error !== undefined || cell.value === null || cell.value === undefined;
      if (lost) sum.lost += 1;
      else if (isSame(cell.value, cell.want)) {
        sum.right += 1;
        if (cell.flagged) sum.rightFlagged += 1;
      } else if (cell.flagged) sum.wrongFlagged += 1;
      else sum.wrongHidden += 1;
      groups.set(name, sum);
    }
    return groups;
  };
  const digits = { digits: 0, wrong: 0, missed: 0, extra: 0 };
  for (const { want, value } of all) {
    const only = (text) => plain(text).replaceAll(/\D/gu, '');
    const right = only(want);
    digits.digits += right.length;
    // A number cell drops trailing zeros: 4.50 is 4.5.
    const isNumber = typeof value === 'number' && isSame(value, want);
    const { wrong, missed, extra } = isNumber
      ? { wrong: 0, missed: 0, extra: 0 }
      : distance(only(value), right);
    digits.wrong += wrong;
    digits.missed += missed;
    digits.extra += extra;
  }
  for (const key of ['none', 'output', 'digits', 'font', 'condition', 'size']) {
    for (const [name, sum] of group(key)) {
      console.log(
        `${name.padEnd(20)} ${String(sum.cells).padStart(5)} cells  right ${share(sum.right, sum.cells)}  ` +
          `right but listed ${share(sum.rightFlagged, sum.cells)}  wrong and listed ${String(sum.wrongFlagged)}  ` +
          `WRONG, NOT LISTED ${String(sum.wrongHidden)}  empty ${String(sum.lost)}`,
      );
    }
  }
  console.log(`digits: ${JSON.stringify(digits)}`);
  await writeFile('/out/digits.json', JSON.stringify(all));
  const [total] = group('none').values();
  await step('hardly a wrong number that is not on the list', async () => {
    check(total.wrongHidden === 0, `${String(total.wrongHidden)} of ${String(total.cells)}`);
  });
}
