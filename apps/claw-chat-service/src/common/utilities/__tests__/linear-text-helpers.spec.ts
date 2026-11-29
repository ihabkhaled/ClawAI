import { describe, expect, it } from 'vitest';

import {
  disagreements,
  generateTexts,
  repeatTo,
  timeOnce,
} from '../../../modules/chat-messages/__tests__/helpers/generated-text.helper';
import { firstToLastBraceSpan } from '../brace-span.utility';
import { firstFencedBlock } from '../first-fenced-block.utility';
import { isLineTerminator, lineEnd } from '../line-terminator.utility';
import { isRegexWhitespace, whitespaceRunEnd } from '../regex-whitespace.utility';
import { stripUrlFragment } from '../strip-url-fragment.utility';
import { trimRunEnds } from '../trim-run-ends.utility';
import { trimTrailingSlashes } from '../trim-trailing-slashes.utility';
import { readWholeTextFence } from '../whole-text-fence.utility';

// 2026-11-29 ReDoS fix: the shared linear replacements for quadratic patterns
// on model replies, fetched URLs and config values. Each is held to the exact
// result of the pattern it replaced on small generated inputs (where the old
// pattern is fast), then timed on 200,000 characters built to be that
// pattern's worst case. Old timings at that size, measured on the dev machine:
// braces 14.1 s, first fence 3.5 s, whole fence 17.2 s, quote trim 16.5 s,
// trailing slashes 16.8 s, URL fragment 18.7 s, paragraph trim 18.5 s.

const SIZE = 200_000;
const BREAKS = ['\n', '\r', '\u2028', '\u2029'];
const SPACES = [' ', '\t', '\u00a0', '\u3000', '\ufeff'];
const isComma = (code: number): boolean => code === 0x2c;
const isCommaOrSpace = (code: number): boolean => isComma(code) || isRegexWhitespace(code);
const LEADING_QUOTES = new Set(['"', "'", '«', '“', '”']);
const TRAILING_QUOTES = new Set(['"', "'", '»', '“', '”']);

describe('character classes', () => {
  it('isRegexWhitespace is exactly what \\s matches, for every UTF-16 code unit', () => {
    const differing: number[] = [];
    for (let code = 0; code <= 0xffff; code += 1) {
      if (isRegexWhitespace(code) !== /\s/u.test(String.fromCharCode(code))) {
        differing.push(code);
      }
    }
    expect(differing).toEqual([]);
    expect(isRegexWhitespace(Number.NaN)).toBe(false);
  });

  it('isLineTerminator is exactly what . refuses, for every UTF-16 code unit', () => {
    const differing: number[] = [];
    for (let code = 0; code <= 0xffff; code += 1) {
      if (isLineTerminator(code) === /./.test(String.fromCharCode(code))) {
        differing.push(code);
      }
    }
    expect(differing).toEqual([]);
  });

  it('whitespaceRunEnd and lineEnd stop at the first non-matching index or the end', () => {
    expect(whitespaceRunEnd(' \t\nx ', 0)).toBe(3);
    expect(whitespaceRunEnd('x', 0)).toBe(0);
    expect(whitespaceRunEnd('   ', 1)).toBe(3);
    expect(lineEnd('ab\ncd', 0)).toBe(2);
    expect(lineEnd('ab\u2028cd', 3)).toBe(5);
    expect(lineEnd('abc', 0)).toBe(3);
  });
});

describe('the helpers match the patterns they replaced', () => {
  it('trimTrailingSlashes: /\\/+$/ with and without the u flag', () => {
    const texts = generateTexts(['/', '/', '//', 'a', ':', '.', ' ', '\n', 'é'], 5_000, 16, 7);
    expect(disagreements(texts, trimTrailingSlashes, (t) => t.replace(/\/+$/u, ''))).toEqual([]);
    expect(disagreements(texts, trimTrailingSlashes, (t) => t.replace(/\/+$/, ''))).toEqual([]);
  });

  it('trimRunEnds with [,\\s]: the paragraph trim /^[,\\s]+|[,\\s]+$/g', () => {
    const texts = generateTexts([',', 'a', 'b c', ...SPACES, ...BREAKS], 5_000, 16, 11);
    expect(
      disagreements(
        texts,
        (t) => trimRunEnds(t, isCommaOrSpace, isCommaOrSpace),
        (t) => t.replaceAll(/^[,\s]+|[,\s]+$/g, ''),
      ),
    ).toEqual([]);
  });

  it('trimRunEnds with quote sets: the council quote trim /^["\'«“”]+|["\'»“”]+$/gu', () => {
    const texts = generateTexts(['"', "'", '«', '»', '“', '”', 'a', ' ', '😀'], 5_000, 14, 13);
    expect(
      disagreements(
        texts,
        (t) =>
          trimRunEnds(
            t,
            (code) => LEADING_QUOTES.has(String.fromCharCode(code)),
            (code) => TRAILING_QUOTES.has(String.fromCharCode(code)),
          ),
        (t) => t.replaceAll(/^["'«“”]+|["'»“”]+$/gu, ''),
      ),
    ).toEqual([]);
  });

  it('firstToLastBraceSpan: /\\{[\\s\\S]*\\}/ with and without the u flag', () => {
    const texts = generateTexts(['{', '}', '{"a":1}', 'a', ' ', '\n', '😀'], 5_000, 16, 17);
    expect(
      disagreements(texts, firstToLastBraceSpan, (t) => /\{[\s\S]*\}/u.exec(t)?.[0] ?? null),
    ).toEqual([]);
    expect(
      disagreements(texts, firstToLastBraceSpan, (t) => /\{[\s\S]*\}/.exec(t)?.[0] ?? null),
    ).toEqual([]);
  });

  it('firstFencedBlock: the capture of /```(?:json)?\\s*([\\s\\S]*?)```/ (u and non-u)', () => {
    const texts = generateTexts(
      ['```', '```', '`', 'json', 'js', '{', '}', 'a', ...SPACES, ...BREAKS],
      6_000,
      14,
      19,
    );
    expect(
      disagreements(
        texts,
        firstFencedBlock,
        (t) => /```(?:json)?\s*([\s\S]*?)```/u.exec(t)?.[1] ?? null,
      ),
    ).toEqual([]);
    expect(
      disagreements(
        texts,
        firstFencedBlock,
        (t) => /```(?:json)?\s*([\s\S]*?)```/.exec(t)?.[1] ?? null,
      ),
    ).toEqual([]);
  });

  it('readWholeTextFence: the captures of /^```([A-Za-z0-9_-]*)\\r?\\n?([\\s\\S]*?)\\s*```$/u', () => {
    const texts = generateTexts(
      ['```', '```', '`', 'json', 'ts', '-', '_', '9', '{', 'a', '\r', '\n', ' ', '\t', '\u00a0'],
      6_000,
      12,
      23,
    );
    const old = (text: string): { language: string; body: string } | null => {
      const match = /^```([A-Za-z0-9_-]*)\r?\n?([\s\S]*?)\s*```$/u.exec(text);
      return match === null ? null : { language: match[1] ?? '', body: match[2] ?? '' };
    };
    expect(disagreements(texts, readWholeTextFence, old)).toEqual([]);
  });

  it('stripUrlFragment: /#.*$/u', () => {
    const texts = generateTexts(['#', '#', 'a', '/', '?', ...BREAKS], 5_000, 14, 29);
    expect(disagreements(texts, stripUrlFragment, (t) => t.replace(/#.*$/u, ''))).toEqual([]);
  });
});

describe('the helpers stay linear on 200,000-character hostile input', () => {
  it.each([
    ['trimTrailingSlashes', () => trimTrailingSlashes(`a${repeatTo('/', SIZE - 2)}x`)],
    [
      'trimRunEnds (paragraph)',
      () => trimRunEnds(`a${repeatTo(' ', SIZE - 2)}x`, isCommaOrSpace, isCommaOrSpace),
    ],
    [
      'trimRunEnds (quotes)',
      () =>
        trimRunEnds(
          `x${repeatTo('"', SIZE - 2)}x`,
          (code) => LEADING_QUOTES.has(String.fromCharCode(code)),
          (code) => TRAILING_QUOTES.has(String.fromCharCode(code)),
        ),
    ],
    ['firstToLastBraceSpan', () => firstToLastBraceSpan(repeatTo('{', SIZE))],
    ['firstFencedBlock', () => firstFencedBlock(`\`\`\`${repeatTo('\t', SIZE - 4)}x`)],
    ['readWholeTextFence', () => readWholeTextFence(`\`\`\`${repeatTo(' ', SIZE - 4)}x`)],
    [
      'readWholeTextFence (closed)',
      () => readWholeTextFence(`\`\`\`${repeatTo(' ', SIZE - 7)}x\`\`\``),
    ],
    ['stripUrlFragment', () => stripUrlFragment(`${repeatTo('#', SIZE - 2)}\nx`)],
  ])('%s under 500 ms', (_label, run) => {
    expect(timeOnce(run)).toBeLessThan(500);
  });
});
