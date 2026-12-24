/**
 * Lines to teach the digit reader of the OCR engine with: random tables, photographed and then cleaned and cut by
 * the engine's own code. Runs inside the worker image:  node training-lines.mjs <seed> <tables> <out file>
 * Every font family under /usr/share/fonts/train is used; the fonts of the benchmark must not be there.
 */
import { execFileSync } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

import { randomFrom, written } from './pictures.mjs';

const load = createRequire('/app/dist/main.js');
const sharp = load('sharp');
const { prepareTable, digitPicture } =
  await import('/app/dist/engines/ocr/ocr-table-image.utility.js');
const { textLines, lineImage } = await import('/app/dist/engines/ocr/ocr-ink.utility.js');
const { DIGIT_TOKENS } = await import('/app/dist/engines/ocr/ocr.constants.js');

const [seed, tables, out] = process.argv.slice(2);
const random = randomFrom(Number(seed));
const upTo = (most) => Math.floor(random() * most);
const pick = (list) => list[upTo(list.length)];
const between = (low, high) => low + random() * (high - low);
const chance = (share) => random() < share;
const fonts = [
  ...new Set(
    execFileSync('fc-list', [':charset=661 6f4 66b 66c 34', '--format', '%{file}|%{family[0]}\n'], {
      encoding: 'utf8',
    })
      .split('\n')
      .filter((line) => line.startsWith('/usr/share/fonts/train'))
      .map((line) => line.split('|')[1]),
  ),
];
// No single alef or heh, O or I: they look just like 1 and 5, so nothing can be learnt from them.
const WORDS =
  'ورق حبر أسود دباسة أقلام دفتر كبير مجلد ممحاة مسطرة مقص الصنف الكمية السعر المبلغ التاريخ الهاتف النسبة الإجمالي المجموع محمد أحمد القاهرة مدفوع كاغذ مداد پوشه چسب گیره خودکار میز قیمت تعداد جمع هاتف كجم جنيه ريال درهم دينار متر م و د ر لا نعم رقم فاتورة عميل ضريبة خصم آخر'.split(
    ' ',
  );
const LATIN = 'Item Qty Price Total Paper Black ink EGP USD kg pcs No OK VIP A B Invoice'.split(
  ' ',
);
const digits = (length) => Array.from({ length }, () => upTo(10)).join('');
const whole = (length) => `${String(1 + upTo(9))}${digits(length - 1)}`;

/** A number as people write it, left to right. */
function numberText() {
  const kind = upTo(14);
  const grouped = whole(4 + upTo(5)).replaceAll(/\B(?=(\d{3})+$)/gu, ',');
  if (kind < 3) return whole(1 + upTo(5));
  if (kind < 5) return `${whole(1 + upTo(4))}.${digits(1 + upTo(3))}`;
  if (kind === 5) return grouped;
  if (kind === 6) return `${grouped}.${digits(2)}`;
  if (kind === 7) return digits(1 + upTo(12));
  if (kind === 8)
    return `${digits(2 + upTo(3))}${pick(['/', '-', '/'])}${digits(2)}${pick(['/', '-', '/'])}${digits(2 + upTo(3))}`;
  if (kind === 9) return chance(0.5) ? `${whole(1 + upTo(3))}%` : `%${whole(1 + upTo(3))}`;
  if (kind === 10)
    return pick([`-${whole(1 + upTo(4))}`, `(${whole(1 + upTo(4))})`, `+${digits(8 + upTo(5))}`]);
  if (kind === 11) return `${digits(2)}:${digits(2)}`;
  if (kind === 12) return `${digits(3 + upTo(2))} ${digits(3 + upTo(5))}`;
  // The same digit side by side, and zeros alone, are where a reader slips.
  return String(upTo(10)).repeat(1 + upTo(5));
}

/** Text elements of one cell and what a reader has to find in it, left to right. */
function cellOf(system) {
  if (chance(0.16))
    return { word: pick(chance(0.8) ? WORDS : LATIN), number: null, isWordFirst: false };
  const own = chance(0.12) ? pick(['arabic', 'persian', 'western']) : system;
  const plain = numberText();
  // Many write the marks of Western numbers between Arabic digits.
  const comma = pick([',', '،']);
  const number = chance(0.6)
    ? written(plain, own)
    : written(plain, own).replaceAll('٫', '.').replaceAll('٬', comma).replaceAll('٪', '%');
  const word = chance(0.12) ? pick(chance(0.7) ? WORDS : LATIN) : null;
  // An amount and its unit stand either way round, by the direction of the text.
  return { word, number, isWordFirst: chance(0.5) };
}

const PERSIAN = '۰۱۲۳۴۵۶۷۸۹';
/** The tokens of a text; digits Arabic and Persian share have one token. */
function tokensOf({ word, number, isWordFirst }) {
  const spelled = (number ?? '')
    .replaceAll(/[۰-۳۷-۹]/gu, (digit) => '٠١٢٣٤٥٦٧٨٩'[PERSIAN.indexOf(digit)])
    .replaceAll('٪', '%')
    .replaceAll('،', '٬');
  const other = word === null ? [] : ['x'];
  return (isWordFirst ? [...other, ...spelled] : [...spelled, ...other]).map((token) => {
    const at = DIGIT_TOKENS.indexOf(token);
    if (at < 0) throw new Error(`no token for ${token}`);
    return at + 1;
  });
}

const escapeXml = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;');

function drawing(rows, columns) {
  const size = between(16, 56);
  const font = pick(fonts);
  const weight = pick([400, 400, 400, 500, 600, 700, 300]);
  const system = pick(['arabic', 'arabic', 'persian', 'persian', 'western']);
  const [wide, high, margin] = [size * 9.5, size * between(1.9, 2.8), size];
  const [width, height] = [
    Math.ceil(columns * wide + margin * 2),
    Math.ceil(rows * high + margin * 2),
  ];
  const ruled = chance(0.75);
  const stroke = `stroke="${pick(['#000', '#333', '#888'])}" stroke-width="${between(1, size / 11).toFixed(1)}"`;
  const paper = pick(['#fff', '#fff', '#fbf6e6', '#eef3f7', '#e8e8e8']);
  const parts = [`<rect width="100%" height="100%" fill="${paper}"/>`];
  const spacing = chance(0.3) ? between(-0.02, 0.12) * size : 0;
  const style = `font-size="${size}" font-family="${font}" font-weight="${weight}" fill="${pick(['#000', '#000', '#222', '#444', '#1b2a6b', '#5a1010'])}"`;
  const truth = [];
  for (let row = 0; row < rows; row += 1) {
    const cells = [];
    const y = margin + (row + between(0.6, 0.7)) * high;
    if (chance(0.15))
      parts.push(
        `<rect x="${margin}" y="${margin + row * high}" width="${columns * wide}" height="${high}" fill="#dfe4ea"/>`,
      );
    for (let column = 0; column < columns; column += 1) {
      const cell = cellOf(system);
      const middle = margin + (column + 0.5) * wide;
      const text = (x, anchor, words, extra = '') =>
        parts.push(
          `<text x="${x}" y="${y}" text-anchor="${anchor}" ${style} ${extra}>${escapeXml(words)}</text>`,
        );
      // Shown strictly left to right, whatever the letters: then the tokens stand in the same order.
      const number = `\u202D${cell.number ?? ''}\u202C`;
      // Wide letters would hide where a space is.
      const spaced =
        spacing === 0 || number.includes(' ') ? '' : `letter-spacing="${spacing.toFixed(2)}"`;
      if (cell.number !== null && cell.word !== null) {
        const [toLeft, toRight] = cell.isWordFirst ? [cell.word, number] : [number, cell.word];
        text(middle, 'end', toLeft, cell.isWordFirst ? '' : spaced);
        text(middle + size * between(0.2, 0.35), 'start', toRight, cell.isWordFirst ? spaced : '');
      } else if (cell.word === null) text(middle, 'middle', number, spaced);
      else text(middle, 'middle', cell.word);
      cells.push(tokensOf(cell));
    }
    truth.push(cells);
  }
  if (ruled) {
    for (let row = 0; row <= rows; row += 1)
      parts.push(`<path d="M${margin} ${margin + row * high}H${width - margin}" ${stroke}/>`);
    for (let column = 0; column <= columns; column += 1)
      parts.push(`<path d="M${margin + column * wide} ${margin}V${height - margin}" ${stroke}/>`);
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${parts.join('')}</svg>`;
  return { svg, truth, size };
}

async function photo({ svg, size }) {
  let picture = await sharp(Buffer.from(svg)).png().toBuffer();
  const step = async (change) => {
    picture = await change(sharp(picture)).png().toBuffer();
  };
  if (chance(0.4)) {
    const { width, height } = await sharp(picture).metadata();
    const shade = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><defs><linearGradient id="g" x1="${random()}" x2="${random()}" y1="${random()}" y2="${random()}"><stop stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="${between(0.1, 0.5)}"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`;
    await step((image) => image.composite([{ input: Buffer.from(shade) }]));
  }
  if (chance(0.5)) await step((image) => image.rotate(between(-6, 6), { background: '#6b5a48' }));
  if (chance(0.6)) await step((image) => image.blur(0.3 + between(0, Math.max(1, size * 0.035))));
  if (chance(0.4)) {
    const { data, info } = await sharp(picture)
      .grayscale()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const strength = between(4, 26);
    for (let at = 0; at < data.length; at += 1)
      data[at] = Math.min(255, Math.max(0, data[at] + (random() + random() - 1) * strength));
    picture = await sharp(data, { raw: info }).png().toBuffer();
  }
  if (chance(0.6))
    picture = await sharp(picture)
      .jpeg({ quality: 35 + upTo(60) })
      .toBuffer();
  const { width } = await sharp(picture).metadata();
  // As the engine does with a small picture.
  if (width < 1000) await step((image) => image.resize({ width: width * 2 }));
  return picture;
}

/** Where the columns stand, from the rows with all their cells; null when that is not a level, even grid. */
function columnCentres(found, columns, width) {
  const whole = found.filter((lines) => lines.length === columns);
  if (whole.length < 3) return null;
  const centres = Array.from({ length: columns }, (_, column) => {
    const own = whole.map((lines) => (lines[column].left + lines[column].right) / 2);
    return own.sort((a, b) => a - b)[Math.floor(own.length / 2)];
  });
  const pitch = (centres.at(-1) - centres[0]) / (columns - 1);
  const isEven = centres.every(
    (centre, column) =>
      Math.abs(centre - width / 2 - (column - (columns - 1) / 2) * pitch) < pitch * 0.3,
  );
  return isEven
    ? centres.map((_, column) => width / 2 + (column - (columns - 1) / 2) * pitch)
    : null;
}

const stream = createWriteStream(out);
let [kept, dropped] = [0, 0];
for (let table = 0; table < Number(tables); table += 1) {
  const [rows, columns] = [10, 5];
  const drawn = drawing(rows, columns);
  const file = path.join('/tmp', `train-${seed}.png`);
  await sharp(await photo(drawn))
    .png()
    .toFile(file);
  await prepareTable(file);
  const picture = await digitPicture(file);
  const seen = [];
  // What is left of the desk or the frame at the edge of a turned photo is no cell.
  const isInside = ({ left, right }) => left > picture.width * 0.03 && right < picture.width * 0.97;
  for (const line of textLines(picture).filter(isInside)) {
    if (seen.length === 0 || line.left < seen.at(-1).at(-1).left) seen.push([]);
    seen.at(-1).push(line);
  }
  const found = seen.filter((lines) => lines.length > 2);
  const centres = columnCentres(found, columns, picture.width);
  if (found.length !== rows || centres === null) {
    dropped += rows * columns;
    continue;
  }
  const pitch = centres[1] - centres[0];
  for (const [row, lines] of found.entries()) {
    for (const [column, centre] of centres.entries()) {
      const own = lines.filter(
        (line) => Math.abs((line.left + line.right) / 2 - centre) < pitch / 2,
      );
      const image = own.length === 1 ? await lineImage(picture, own[0]) : null;
      // A cell in two pieces or none is no example of what was written.
      if (image === null || image.width > 512) {
        dropped += 1;
        continue;
      }
      const tokens = drawn.truth[row][column];
      const head = Buffer.alloc(3);
      head.writeUInt16LE(image.width);
      head.writeUInt8(tokens.length, 2);
      stream.write(Buffer.concat([head, Buffer.from(tokens), image.data]));
      kept += 1;
    }
  }
}
await new Promise((resolve) => stream.end(resolve));
await rm(path.join('/tmp', `train-${seed}.png`), { force: true });
console.log(
  `seed ${seed}: ${String(kept)} lines, ${String(dropped)} dropped, ${String(fonts.length)} fonts`,
);
