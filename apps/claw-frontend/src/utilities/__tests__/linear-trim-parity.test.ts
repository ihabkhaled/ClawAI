import { describe, expect, it } from 'vitest';

import { RUNTIME_ACTIVE_SUFFIX } from '@/constants/model-scale.constants';
import { trimEndWhere, trimWhere } from '@/utilities/char-trim.utility';
import { formatCreditRatePercent } from '@/utilities/credit.utility';
import { microUsdToUsdInput } from '@/utilities/micro-usd-input.utility';
import { microUsdToDecimalString } from '@/utilities/model-cost.utility';
import { parseParameterCountText } from '@/utilities/model-scale.utility';
import { readRuntimeSizeText } from '@/utilities/runtime-size-text.utility';
import { isWhitespaceChar } from '@/utilities/text-scan.utility';
import { calloutKindOf } from '@/utilities/thread-callout.utility';
import { slugifyHeading } from '@/utilities/thread-heading-slug.utility';

import { SPACE_TOKENS, generateTexts, timeOf } from './linear-text-fixtures';

// 2026-11-29: the patterns these scans replaced, kept here only for parity on small inputs.
const OLD_RUNTIME_TOTAL = /^\s*(\d+\.?\d*)\s*([kmbt])\s*$/i;
const OLD_RUNTIME_ACTIVE = /^\s*(\d+\.?\d*)\s*([kmbt])\s*active\s*\)\s*$/i;

describe('character trims return what the trailing-run regexes returned', () => {
  const inputs = generateTexts(
    ['0', '00', '1', '-', '--', ',', ':', '：', 'a', ...SPACE_TOKENS],
    8_000,
    10,
    31,
  );

  it.each([
    ['zeros', /0+$/u, (char: string) => char === '0'],
    ['commas', /,+$/u, (char: string) => char === ','],
    ['dashes', /-+$/gu, (char: string) => char === '-'],
    [
      'colons and spaces',
      /[:：\s]+$/gu,
      (char: string) => char === ':' || char === '：' || isWhitespaceChar(char),
    ],
  ] as const)('trimEndWhere: %s', (_name, pattern, isTrimmed) => {
    for (const text of inputs) {
      expect(trimEndWhere(text, isTrimmed)).toBe(text.replace(pattern, ''));
    }
  });

  it('trimWhere: leading and trailing dashes', () => {
    for (const text of inputs) {
      expect(trimWhere(text, (char) => char === '-')).toBe(text.replaceAll(/^-+|-+$/gu, ''));
    }
  });

  it('isWhitespaceChar is the regex \\s on every UTF-16 unit', () => {
    const differences: number[] = [];
    for (let code = 0; code <= 0xffff; code += 1) {
      const char = String.fromCharCode(code);
      if (isWhitespaceChar(char) !== /\s/u.test(char)) {
        differences.push(code);
      }
    }
    expect(differences).toStrictEqual([]);
  });
});

describe('readRuntimeSizeText reads what the runtime size patterns read', () => {
  const tokens = [
    '1',
    '7',
    '42',
    '.',
    '..',
    'b',
    'B',
    'k',
    'M',
    't',
    'x',
    'active',
    'ACTIVE',
    'Active',
    ')',
    '(',
    'K',
    ...SPACE_TOKENS,
  ];
  const inputs = generateTexts(tokens, 20_000, 8, 37);

  it('the total half', () => {
    for (const text of inputs) {
      const old = OLD_RUNTIME_TOTAL.exec(text);
      const expected = old === null ? null : { amount: old[1], unit: old[2] };
      expect(readRuntimeSizeText(text, [])).toStrictEqual(expected);
    }
  });

  it('the active half', () => {
    for (const text of inputs) {
      const old = OLD_RUNTIME_ACTIVE.exec(text);
      const expected = old === null ? null : { amount: old[1], unit: old[2] };
      expect(readRuntimeSizeText(text, RUNTIME_ACTIVE_SUFFIX)).toStrictEqual(expected);
    }
  });

  it('keeps the Kelvin sign out, as the non-unicode pattern did', () => {
    expect(readRuntimeSizeText('7K', [])).toBeNull();
    expect(OLD_RUNTIME_TOTAL.exec('7K')).toBeNull();
  });
});

describe('hostile input finishes in time', () => {
  // Measured before the change at 200,000 characters (2026-11-29): the runtime size patterns 46-60 s,
  // the zero, comma and dash trims 11-22 s, the callout label trim 14-17.5 s (two runs, different machine load).
  const SIZE = 200_000;

  it('a 200,000-digit runtime size string is rejected in under 500 ms', () => {
    const text = `${'1'.repeat(SIZE)}x`;
    expect(timeOf(() => parseParameterCountText(`${text} (${text}`))).toBeLessThan(500);
    expect(parseParameterCountText(`${text} (${text}`)).toBeNull();
  });

  it('trims of 200,000 zeros, commas and dashes take under 500 ms', () => {
    expect(timeOf(() => trimEndWhere(`${'0'.repeat(SIZE)}1`, (char) => char === '0'))).toBeLessThan(
      500,
    );
    expect(timeOf(() => slugifyHeading(`http://${'-'.repeat(SIZE)}x`))).toBeLessThan(500);
    expect(timeOf(() => trimWhere(`${'-'.repeat(SIZE)}x`, (char) => char === '-'))).toBeLessThan(
      500,
    );
  });

  it('a callout label ending in 200,000 spaces is read in under 500 ms', () => {
    const label = `Note${' '.repeat(SIZE)}x`;
    const blockquote = {
      type: 'element',
      tagName: 'blockquote',
      children: [
        {
          type: 'element',
          tagName: 'p',
          children: [
            { type: 'element', tagName: 'strong', children: [{ type: 'text', value: label }] },
          ],
        },
      ],
    };
    expect(timeOf(() => calloutKindOf(blockquote))).toBeLessThan(500);
  });

  it('the number formatters keep their answers', () => {
    expect(formatCreditRatePercent(2550)).toBe('25.5');
    expect(formatCreditRatePercent(2501)).toBe('25.01');
    expect(microUsdToUsdInput(1_500_000)).toBe('1.5');
    expect(microUsdToUsdInput(2_000_000)).toBe('2');
    expect(microUsdToDecimalString(75_000)).toBe('0.075');
    expect(microUsdToDecimalString(2_500_000)).toBe('2.50');
  });
});
