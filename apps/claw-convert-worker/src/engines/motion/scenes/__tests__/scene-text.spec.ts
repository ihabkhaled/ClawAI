import { describe, expect, it } from 'vitest';

import { ScriptKind } from '../scene.enums';
import {
  breakUnits,
  cleanText,
  escapeXml,
  isRtlText,
  measureText,
  mixesScripts,
  scriptOf,
  wrapText,
} from '../scene-text.utility';

describe('cleanText', () => {
  it('drops controls, bidi overrides and lone surrogates, and tidies spaces', () => {
    expect(cleanText('a\u0000b\u202Ec \t d\r\ne\uD800')).toBe('a bc d\ne');
  });
  it('is empty for anything that is not text', () => {
    expect(cleanText(42)).toBe('');
    expect(cleanText(undefined)).toBe('');
  });
  it('cuts a huge text', () => {
    expect(cleanText('x'.repeat(100_000)).length).toBeLessThanOrEqual(2000);
  });
});

describe('escapeXml', () => {
  it('escapes every markup character', () => {
    expect(escapeXml(`<a href="x">&'</a>`)).toBe(
      '&lt;a href=&quot;x&quot;&gt;&amp;&apos;&lt;/a&gt;',
    );
  });
});

describe('scripts and direction', () => {
  it('names scripts', () => {
    expect(scriptOf('ع')).toBe(ScriptKind.ARABIC);
    expect(scriptOf('中')).toBe(ScriptKind.HAN);
    expect(scriptOf('か')).toBe(ScriptKind.KANA);
    expect(scriptOf('한')).toBe(ScriptKind.HANGUL);
    expect(scriptOf('ก')).toBe(ScriptKind.THAI);
    expect(scriptOf('अ')).toBe(ScriptKind.INDIC);
    expect(scriptOf('7')).toBe(ScriptKind.COMMON);
  });
  it('follows the first strong letter, then the language', () => {
    expect(isRtlText('مرحبا Claw', 'en')).toBe(true);
    expect(isRtlText('Claw مرحبا', 'ar')).toBe(false);
    expect(isRtlText('2026', 'ar')).toBe(true);
    expect(isRtlText('2026', 'en')).toBe(false);
    expect(isRtlText('שלום', 'en')).toBe(true);
  });
  it('flags a complex script sharing a line with another letter script', () => {
    expect(mixesScripts('نتائج Claw')).toBe(true);
    expect(mixesScripts('نتائج 2026')).toBe(false);
    expect(mixesScripts('Hello 世界')).toBe(false);
  });
});

describe('wrapText', () => {
  const size = 20;
  const fits = (lines: string[], width: number): boolean =>
    lines.every((line) => measureText(line, size, 400) <= width);

  it('wraps words inside the width', () => {
    const lines = wrapText('the quick brown fox jumps over the lazy dog', 200, size, 400, 'en');
    expect(lines.length).toBeGreaterThan(1);
    expect(fits(lines, 200)).toBe(true);
    expect(lines.join(' ')).toBe('the quick brown fox jumps over the lazy dog');
  });
  it('cuts a word wider than the line between letters', () => {
    const lines = wrapText('x'.repeat(200), 120, size, 400, 'en');
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join('')).toBe('x'.repeat(200));
    expect(fits(lines, 120)).toBe(true);
  });
  it('never splits a letter and its marks', () => {
    const word = 'नमस्ते'.repeat(20);
    const lines = wrapText(word, 100, size, 400, 'hi');
    expect(lines.join('')).toBe(word);
    for (const line of lines.slice(1)) {
      expect(/^\p{M}/u.test(line)).toBe(false);
    }
  });
  it('breaks Chinese without a space and keeps closing marks off a line start', () => {
    const text = '这是一段很长的中文文字，用来测试换行是否正确。（括号）「引号」！';
    const lines = wrapText(text, 160, size, 400, 'zh');
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join('')).toBe(text);
    for (const line of lines.slice(1)) {
      expect('，。！）」'.includes(line[0] ?? '')).toBe(false);
    }
  });
  it('breaks Japanese and Thai at dictionary words', () => {
    expect(breakUnits('今日は天気がいいです', 'ja').length).toBeGreaterThan(1);
    expect(breakUnits('วันนี้อากาศดีมาก', 'th').length).toBeGreaterThan(1);
  });
  it('keeps explicit paragraphs', () => {
    expect(wrapText('a\n\nb', 500, size, 400, 'en')).toEqual(['a', '', 'b']);
  });
  it('accepts a bad language tag', () => {
    expect(wrapText('hello world', 500, size, 400, 'not a tag!!')).toEqual(['hello world']);
  });
});
