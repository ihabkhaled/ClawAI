import {
  ANY_DIGIT,
  ARABIC_DIGIT,
  ARABIC_ONLY,
  DIGIT_READING,
  INK_THRESHOLD,
  LINE,
  OTHER_TOKEN,
  PERSIAN_ONLY,
} from './ocr.constants';
import { loadDigitNets, readDigits } from './ocr-digit-net.utility';
import { lineImage, textLines } from './ocr-ink.utility';
import type {
  OcrBox,
  OcrDigitNet,
  OcrDigitReading,
  OcrDigitToken,
  OcrGrayPicture,
  OcrNumberOptions,
  OcrPageNumbers,
  OcrReadLine,
  OcrSpan,
  OcrSpelledNumber,
  OcrTextLine,
  OcrWord,
} from './ocr.types';

function spelled(tokens: readonly OcrDigitToken[]): string {
  return tokens.map(({ text }) => text).join('');
}

function isMark(text: string): boolean {
  return /^[\u066B\u066C.,]$/u.test(text);
}

function digitsIn(text: string): number {
  return text.match(/\p{Nd}/gu)?.length ?? 0;
}

/** The same number, whatever its digits and marks look like. */
export function sameNumber(one: string, other: string): boolean {
  const plain = (text: string): string =>
    text
      .replaceAll(/[\u0660-\u0669\u06F0-\u06F9]/gu, (digit) => String(digit.charCodeAt(0) & 0xf))
      .replaceAll(/[\u066B\u066C\u060C.,]/gu, '.')
      .replaceAll('\u066A', '%')
      .replaceAll(/[^\d.%/:+()-]/gu, '');
  return plain(one) === plain(other);
}

/**
 * Every reader has its say. When they do not agree on a number, the surest one is given with its share
 * of the votes: at most a half of two, which is never enough to be sure.
 */
export function agreed(readings: readonly OcrDigitReading[]): OcrDigitReading {
  const [first = { tokens: [], confidence: 0 }, ...others] = [...readings].sort(
    (a, b) => b.confidence - a.confidence,
  );
  const isAgreed = others.every(({ tokens }) => sameNumber(spelled(tokens), spelled(first.tokens)));
  const least = Math.min(...readings.map((one) => one.confidence));
  // The same number with another mark in it: which one it is stays open.
  const tokens = first.tokens.map((token, index) => {
    const isSame = others.every((other) => other.tokens.at(index)?.text === token.text);
    return isSame ? token : { ...token, share: 0 };
  });
  return { tokens, confidence: isAgreed ? least : first.confidence / readings.length };
}

export async function readLine(
  nets: readonly OcrDigitNet[],
  picture: OcrGrayPicture,
  line: OcrTextLine,
): Promise<OcrReadLine> {
  const image = await lineImage(picture, line);
  return { line, reading: agreed(nets.map((net) => readDigits(net, image))) };
}

/** `1,234`, `12,345.6`: groups of three. */
function isGrouped(text: string, decimal: string, group: string): boolean {
  const [whole = ''] = text.split(decimal);
  const [first = '', ...others] = whole.split(group);
  return (
    digitsIn(first) > 0 &&
    digitsIn(first) <= DIGIT_READING.GROUP &&
    others.every((part) => digitsIn(part) === DIGIT_READING.GROUP)
  );
}

/**
 * What the marks between the digits mean. Three digits after the only mark can be thousands or
 * thousandths, which is a factor of a thousand, and the two marks look alike in many fonts: that
 * number is always doubtful, however sure the reader is of the mark.
 */
function withMarks(tokens: readonly OcrDigitToken[], isWestern: boolean): OcrSpelledNumber {
  const [decimal, group] = isWestern ? ['.', ','] : ['\u066B', '\u066C'];
  const marks = tokens.filter(({ text }) => isMark(text));
  const last = marks.at(-1);
  if (last === undefined) {
    return { text: spelled(tokens), isClear: true };
  }
  const end = tokens.slice(tokens.indexOf(last) + 1).filter(({ text }) => ANY_DIGIT.test(text));
  const isAlone = marks.length === 1;
  const isThree = end.length === DIGIT_READING.GROUP;
  const isGroup = isThree && (!isAlone || last.text === '\u066C' || last.text === ',');
  const text = tokens
    .map((token) => {
      const mark = token === last && !isGroup ? decimal : group;
      return isMark(token.text) ? mark : token.text;
    })
    .join('');
  if (isAlone && !isGroup) {
    return { text, isClear: end.length > 0 && !isThree };
  }
  if (isGrouped(text, decimal, group)) {
    return { text, isClear: !isAlone };
  }
  // A date with dots, for one: as printed.
  const isClear = !isAlone && marks.every(({ share }) => share >= DIGIT_READING.SURE_MARK);
  return { text: spelled(tokens), isClear };
}

/** The number as it is written, sign first and percent last, whichever way round it was printed. */
export function numberText(tokens: readonly OcrDigitToken[], isPersian: boolean): OcrSpelledNumber {
  const digits = tokens.filter(({ text }) => ANY_DIGIT.test(text));
  const isWestern = digits.filter(({ text }) => ARABIC_DIGIT.test(text)).length * 2 < digits.length;
  const own = tokens.map((token) => {
    if (!ANY_DIGIT.test(token.text)) {
      return token;
    }
    const value = token.text.charCodeAt(0) & 0xf;
    const text = isWestern
      ? String(value)
      : String.fromCharCode((isPersian ? 0x06f0 : 0x0660) + value);
    return { ...token, text };
  });
  const { text, isClear } = withMarks(own, isWestern);
  const sign = /^[+-]|[+-]$/u.exec(text)?.[0] ?? '';
  const percent = text.includes('%') ? (isWestern ? '%' : '\u066A') : '';
  const core = text.replaceAll('%', '').replace(/^[+-]|[+-]$/u, '');
  return { text: `${sign}${core}${percent}`, isClear };
}

/** The part of a line that is a number, when it is one stretch: an amount beside its unit. */
export function numberIn({ reading }: OcrReadLine): OcrDigitToken[] | null {
  const { tokens } = reading;
  const own = tokens.flatMap(({ text }, index) =>
    text === OTHER_TOKEN || text === ' ' ? [] : [index],
  );
  const number = tokens.slice(own.at(0) ?? 0, (own.at(-1) ?? -1) + 1);
  const isNumber =
    number.some(({ text }) => ANY_DIGIT.test(text)) &&
    !number.some(({ text }) => text === OTHER_TOKEN);
  return isNumber ? number : null;
}

/** The middle of the widest white gap between two places on a line. */
function gapBetween(picture: OcrGrayPicture, line: OcrTextLine, from: number, to: number): number {
  const { data, width } = picture;
  const isWhite = (x: number): boolean => {
    for (let y = line.top; y < line.bottom; y += 1) {
      if ((data.at(y * width + x) ?? 0) < INK_THRESHOLD) {
        return false;
      }
    }
    return true;
  };
  let [widest, middle, start] = [0, Math.round((from + to) / 2), from];
  for (let x = from; x <= to; x += 1) {
    if (x < to && isWhite(x)) {
      continue;
    }
    if (x - start > widest) {
      [widest, middle] = [x - start, Math.round((start + x) / 2)];
    }
    start = x + 1;
  }
  return middle;
}

/** Where the number stands: up to the widest white gap between it and the word beside it. */
function boxOf(
  picture: OcrGrayPicture,
  { line, reading }: OcrReadLine,
  number: readonly OcrDigitToken[],
): OcrSpan {
  const margin = line.size * LINE.MARGIN;
  const wide = line.right - line.left + margin * 2;
  const at = (share: number): number => Math.round(line.left - margin + share * wide);
  const [first, last] = [number.at(0), number.at(-1)];
  const others = reading.tokens.filter(({ text }) => text === OTHER_TOKEN);
  const before = [...others].reverse().find((one) => one.right <= (first?.left ?? 0));
  const after = others.find((one) => one.left >= (last?.right ?? 1));
  return {
    left: before ? gapBetween(picture, line, at(before.right), at(first?.left ?? 0)) : line.left,
    right: after ? gapBetween(picture, line, at(last?.right ?? 1), at(after.left)) : line.right,
  };
}

function countOf(lines: readonly OcrReadLine[], digit: RegExp): number {
  return lines.flatMap(({ reading }) => reading.tokens).filter(({ text }) => digit.test(text))
    .length;
}

/** Enough numbers are in Arabic digits, and not only one among many Western ones. */
function hasArabicDigits(lines: readonly OcrReadLine[]): boolean {
  const numbers = lines.filter(
    (one) => one.reading.confidence >= DIGIT_READING.CLEAR && numberIn(one) !== null,
  );
  const arabic = numbers.filter((one) => countOf([one], ARABIC_DIGIT) > 0);
  return (
    arabic.length * DIGIT_READING.MIN_SHARE >= numbers.length &&
    countOf(arabic, ARABIC_DIGIT) >= DIGIT_READING.MIN_DIGITS
  );
}

/**
 * The numbers of a table in Arabic or Persian digits, read by the digit reader; none for any other
 * page. What it cannot read well enough to say anything is left to tesseract, as `unsure`.
 */
export async function readArabicNumbers(
  picture: OcrGrayPicture,
  { sureFrom, until }: OcrNumberOptions,
): Promise<OcrPageNumbers> {
  const lines = textLines(picture).filter(
    ({ left, right, size }) => right - left <= size * DIGIT_READING.MAX_WIDTH,
  );
  const nets = loadDigitNets();
  const read: OcrReadLine[] = [];
  const unsure: OcrBox[] = [];
  for (const line of lines) {
    if (read.length === DIGIT_READING.SAMPLE && !hasArabicDigits(read)) {
      break;
    }
    if (Date.now() < until) {
      read.push(await readLine(nets, picture, line));
    } else {
      unsure.push(line);
    }
  }
  if (!hasArabicDigits(read)) {
    return { numbers: [], unsure: [] };
  }
  const isPersian = countOf(read, PERSIAN_ONLY) > countOf(read, ARABIC_ONLY);
  const numbers: OcrWord[] = [];
  for (const one of read) {
    const number = numberIn(one);
    const { confidence, tokens } = one.reading;
    if (number === null || confidence < DIGIT_READING.READABLE) {
      if (tokens.some(({ text }) => ANY_DIGIT.test(text))) {
        unsure.push(one.line);
      }
      continue;
    }
    const { left, right } = boxOf(picture, one, number);
    const { centre, size } = one.line;
    const { text, isClear } = numberText(number, isPersian);
    const isDoubtful = !isClear || confidence * 100 < sureFrom;
    numbers.push({
      ...{ left, top: centre - size / 2, width: right - left, height: size },
      ...{ text, confidence: Math.floor(confidence * 100), isDoubtful },
    });
  }
  return { numbers, unsure };
}

/**
 * Marks every number tesseract read on a page with Arabic digits, and every word where the digit
 * reader was lost: tesseract takes one such digit for another without a doubt.
 */
export function withDoubts(
  words: readonly OcrWord[],
  { numbers, unsure }: OcrPageNumbers,
): OcrWord[] {
  const isArabic = numbers.length > 0 || words.some(({ text }) => ARABIC_DIGIT.test(text));
  const isUnsure = ({ left, top, width, height }: OcrWord): boolean =>
    unsure.some(
      (box) =>
        left < box.right && left + width > box.left && top < box.bottom && top + height > box.top,
    );
  return words.map((word) =>
    isArabic && (ANY_DIGIT.test(word.text) || isUnsure(word))
      ? { ...word, isDoubtful: true }
      : word,
  );
}
