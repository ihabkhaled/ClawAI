import sharp from 'sharp';

import {
  ANY_DIGIT,
  ARABIC_LETTER,
  DIGIT_READING,
  PERSIAN_LETTER,
  RTL_LETTER,
} from './ocr.constants';
import { numberIn, numberText, readLine, sameNumber } from './ocr-arabic-digits.utility';
import { loadDigitNets } from './ocr-digit-net.utility';
import { textLines } from './ocr-ink.utility';
import { pagePicture } from './ocr-table-image.utility';
import type {
  OcrCheckOptions,
  OcrDigitNet,
  OcrGrayPicture,
  OcrReading,
  OcrSpelledNumber,
  OcrWord,
} from './ocr.types';

/** The part of the page a word stands on, with a little paper around it. */
function cutOut(page: OcrGrayPicture, word: OcrWord, scale: number): OcrGrayPicture {
  const edge = Math.round(word.height * scale * DIGIT_READING.EDGE);
  const left = Math.max(0, Math.round(word.left * scale) - edge);
  const top = Math.max(0, Math.round(word.top * scale) - edge);
  const right = Math.min(page.width, Math.round((word.left + word.width) * scale) + edge);
  const bottom = Math.min(page.height, Math.round((word.top + word.height) * scale) + edge);
  const [width, height] = [Math.max(1, right - left), Math.max(1, bottom - top)];
  const data = Buffer.concat(
    Array.from({ length: height }, (_, y) => {
      const from = (top + y) * page.width + left;
      return page.data.subarray(from, from + width);
    }),
  );
  return { data, width, height };
}

/** Persian has letters and three digits of its own. */
function isPersianText(text: string): boolean {
  const count = (letters: RegExp): number => text.match(letters)?.length ?? 0;
  return count(PERSIAN_LETTER) > count(ARABIC_LETTER);
}

/** The number a word shows, as the digit reader sees it; null when it sees none. */
async function numberOf(
  nets: readonly OcrDigitNet[],
  cut: OcrGrayPicture,
  { sureFrom, isPersian }: { sureFrom: number; isPersian: boolean },
): Promise<OcrSpelledNumber | null> {
  const [line] = textLines(cut).sort((a, b) => b.right - b.left - (a.right - a.left));
  if (line === undefined || line.right - line.left > line.size * DIGIT_READING.MAX_WIDTH) {
    return null;
  }
  const read = await readLine(nets, cut, line);
  const number = numberIn(read);
  const isWhole = number !== null && number.length === read.reading.tokens.length;
  if (number === null || !isWhole || read.reading.confidence < DIGIT_READING.READABLE) {
    return null;
  }
  const { text, isClear } = numberText(number, isPersian);
  return { text, isClear: isClear && read.reading.confidence * 100 >= sureFrom };
}

/** The word as it should stand in the text, and whether it is to be checked by eye. */
function checked(word: OcrWord, seen: OcrSpelledNumber | null, canCorrect: boolean): OcrWord {
  const hasDigit = ANY_DIGIT.test(word.text);
  // One stroke can be a letter: a word without a digit is a number only when more of it says so.
  const isNumber = hasDigit || (seen?.text.match(/\p{Nd}/gu)?.length ?? 0) > 1;
  if (!isNumber || (seen?.isClear === true && sameNumber(seen.text, word.text))) {
    return word;
  }
  const isCorrected = seen?.isClear === true && canCorrect;
  return isCorrected ? { ...word, text: seen.text } : { ...word, isDoubtful: true };
}

/**
 * Reads the numbers of an Arabic or Persian text once more with the digit reader. What both see alike
 * stands; what only the digit reader is sure of is corrected where the text can still be changed;
 * everything else is marked to be checked.
 */
export async function withCheckedNumbers(
  file: string,
  reading: OcrReading,
  { sureFrom, until, canCorrect }: OcrCheckOptions,
): Promise<OcrReading> {
  const isCandidate = ({ text }: OcrWord): boolean => text.match(RTL_LETTER) === null;
  if (!reading.words.some(isCandidate)) {
    return reading;
  }
  const nets = loadDigitNets();
  const page = await pagePicture(file);
  const { width = page.width } = await sharp(file).metadata();
  const look = { sureFrom, isPersian: isPersianText(reading.text) };
  const words: OcrWord[] = [];
  let { text } = reading;
  let cursor = 0;
  for (const word of reading.words) {
    if (!isCandidate(word)) {
      words.push(word);
      continue;
    }
    const isLate = Date.now() >= until;
    const cut = cutOut(page, word, page.width / width);
    const right = checked(word, isLate ? null : await numberOf(nets, cut, look), canCorrect);
    const at = text.indexOf(word.text, cursor);
    if (right.text !== word.text && at >= 0) {
      text = `${text.slice(0, at)}${right.text}${text.slice(at + word.text.length)}`;
    }
    cursor = at < 0 ? cursor : at + right.text.length;
    // A correction that has no place in the text is not made, so the number has to be checked.
    words.push(right.text !== word.text && at < 0 ? { ...word, isDoubtful: true } : right);
  }
  return { ...reading, words, text };
}
