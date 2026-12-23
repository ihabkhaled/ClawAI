import { FileErrorCode } from '@claw/shared-types';

import {
  BARCODE,
  CODE_128,
  CODE_128_START_B,
  CODE_128_START_C,
  CODE_128_STOP,
  EAN_DIGITS,
  EAN_MIDDLE,
  EAN_PARITY,
  EAN_SIDE,
  SHOP_DIGITS,
} from '../constants/barcode.constants';
import { COLORS } from '../constants/visual.constants';
import { BarcodeFormat, ShapeKind, VisualCheck } from '../enums/visual.enum';
import type { Barcode, BarcodeSpec, LaidOutScene, Shape } from '../types/visual.types';
import { textShape } from './scene.utility';
import { VisualError } from './visual-error.utility';

function refuse(): never {
  throw new VisualError(FileErrorCode.UNSUPPORTED_SOURCE, VisualCheck.BARCODE);
}

/** The last digit of a shop code, which proves the others were read or typed right. */
function checkDigit(digits: string): string {
  const sum = [...digits]
    .reverse()
    .reduce((total, digit, index) => total + Number(digit) * (index % 2 === 0 ? 3 : 1), 0);
  return String((10 - (sum % 10)) % 10);
}

function isShopCode(text: string): boolean {
  return /^\d+$/u.test(text) && checkDigit(text.slice(0, -1)) === text.at(-1);
}

/**
 * The kind of code when nobody named one. A 12 or 13 digit number with a wrong check digit is a shop
 * code with a typing mistake: refused, or a till would sell something else.
 */
function kindOf(text: string): BarcodeFormat {
  if (/^\d{12,13}$/u.test(text)) {
    if (!isShopCode(text)) {
      refuse();
    }
    return text.length === 13 ? BarcodeFormat.EAN13 : BarcodeFormat.UPCA;
  }
  return text.length === 8 && isShopCode(text) ? BarcodeFormat.EAN8 : BarcodeFormat.CODE128;
}

function digitBars(digits: string): string {
  return [...digits].map((digit) => EAN_DIGITS.at(Number(digit)) ?? '').join('');
}

/** EAN-8, or EAN-13 whose first digit is told by which left digits are written backwards. */
function shopBars(code: string): string {
  const isLong = code.length === 13;
  const parity = isLong ? (EAN_PARITY.at(Number(code[0])) ?? '') : 'LLLL';
  const digits = isLong ? code.slice(1) : code;
  const left = [...digits.slice(0, parity.length)].map((digit, index) => {
    const widths = digitBars(digit);
    return parity.at(index) === 'G' ? [...widths].reverse().join('') : widths;
  });
  const right = digitBars(digits.slice(parity.length));
  return `${EAN_SIDE}${left.join('')}${EAN_MIDDLE}${right}${EAN_SIDE}`;
}

/** Code 128 of printable ASCII: pairs of digits when it is all digits, else one symbol a character. */
function plainBars(text: string): string {
  if (!/^[ -~]+$/u.test(text)) {
    refuse();
  }
  const isPairs = text.length % 2 === 0 && /^\d+$/u.test(text);
  const values = isPairs
    ? (text.match(/\d\d/gu) ?? []).map(Number)
    : [...text].map((char) => char.charCodeAt(0) - 32);
  const start = isPairs ? CODE_128_START_C : CODE_128_START_B;
  const sum = values.reduce((total, value, index) => total + value * (index + 1), start);
  return [start, ...values, sum % 103, CODE_128_STOP].map((value) => CODE_128.at(value)).join('');
}

function shopCode(text: string, format: BarcodeFormat, digits: number): string {
  if (!/^\d+$/u.test(text)) {
    refuse();
  }
  const code = text.length === digits ? text + checkDigit(text) : text;
  if (code.length !== digits + 1 || !isShopCode(code)) {
    refuse();
  }
  // A UPC-A is the EAN-13 that starts with 0.
  return format === BarcodeFormat.UPCA ? `0${code}` : code;
}

/** Bars and spaces by turns, starting with a bar, and the text printed under them. */
export function encodeBarcode(value: string, wanted?: BarcodeFormat): Barcode {
  const format = wanted ?? kindOf(value);
  const digits = SHOP_DIGITS.get(format);
  const code = digits === undefined ? value : shopCode(value, format, digits);
  const widths = digits === undefined ? plainBars(code) : shopBars(code);
  return {
    bars: [...widths].map(Number),
    text: format === BarcodeFormat.UPCA ? code.slice(1) : code,
  };
}

export function layoutBarcode(spec: BarcodeSpec): LaidOutScene {
  const { bars, text } = encodeBarcode(spec.text, spec.format);
  const { module, height, quietModules, textRow } = BARCODE;
  const shapes: Shape[] = [];
  let x = quietModules * module;
  for (const [index, widths] of bars.entries()) {
    const width = widths * module;
    if (index % 2 === 0) {
      shapes.push({ kind: ShapeKind.RECT, x, y: 0, width, height, fill: COLORS.ink });
    }
    x += width;
  }
  const width = x + quietModules * module;
  shapes.push(textShape(text, { x: 0, y: height, width, height: textRow }));
  return { width, height: height + textRow, shapes, items: 1 };
}
