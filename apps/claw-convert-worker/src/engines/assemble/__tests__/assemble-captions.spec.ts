import { describe, expect, it } from 'vitest';

import { CaptionScript } from '../assemble.enums';
import { assDocument, captionCues } from '../assemble-caption-ass.utility';
import { SCRIPT_STYLES } from '../assemble-caption.constants';
import { captionText, scriptOf } from '../assemble-caption-text.utility';
import { graphemesOf, wrapCaption } from '../assemble-caption-wrap.utility';

describe('captionText', () => {
  it('leaves nothing that ASS could read as a tag, an override block or a new line', () => {
    const text = captionText('a {\\fnEvil}b\\Nc\r\nd\u2028e\u202Efg\u0000h');
    // oxlint-disable-next-line no-control-regex -- the control characters are exactly what must be gone
    expect(text).not.toMatch(/[{}\\\n\r\u2028\u202E\u0000]/u);
    expect(text).toContain('Evil');
  });

  it('keeps Arabic letters, the joiners that Persian needs, and drops colour emoji', () => {
    expect(captionText('مرحبا بالعالم')).toBe('مرحبا بالعالم');
    expect(captionText('می\u200Cخواهم')).toContain('\u200C');
    expect(captionText('hello 😀')).toBe('hello');
  });

  it('bounds a huge text before working on it', () => {
    expect(captionText('x'.repeat(100_000)).length).toBeLessThanOrEqual(2000);
  });
});

describe('scriptOf', () => {
  it.each<[string, CaptionScript]>([
    ['Hello', CaptionScript.LATIN],
    ['مرحبا Claw', CaptionScript.ARABIC],
    ['שלום', CaptionScript.HEBREW],
    ['नमस्ते', CaptionScript.DEVANAGARI],
    ['สวัสดี', CaptionScript.THAI],
    ['こんにちは世界', CaptionScript.KANA],
    ['안녕하세요', CaptionScript.HANGUL],
    ['你好世界', CaptionScript.HAN],
  ])('%s', (text, script) => {
    expect(scriptOf(text)).toBe(script);
  });
});

describe('wrapCaption', () => {
  it('breaks a spaced text at spaces and never past the limit', () => {
    const lines = wrapCaption(
      'one two three four five six',
      SCRIPT_STYLES[CaptionScript.LATIN],
      10,
    );
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.every((line) => graphemesOf(line).length <= 10)).toBe(true);
    expect(lines.join(' ')).toBe('one two three four five six');
  });

  it('breaks Chinese and Arabic text inside their limits', () => {
    const han = '我们今天要一起看看这个新功能是怎么工作的，非常简单。';
    const hanLines = wrapCaption(han, SCRIPT_STYLES[CaptionScript.HAN], 14);
    expect(hanLines.every((line) => graphemesOf(line).length <= 14)).toBe(true);
    expect(hanLines.join('')).toBe(han);
    const arabic = 'اليوم سنتعلم معا كيف يعمل هذا الشيء الجديد بسهولة تامة';
    const arabicLines = wrapCaption(arabic, SCRIPT_STYLES[CaptionScript.ARABIC], 28);
    expect(arabicLines.every((line) => graphemesOf(line).length <= 28)).toBe(true);
    expect(arabicLines.join(' ')).toBe(arabic);
  });

  it('cuts one piece that is longer than a line', () => {
    const lines = wrapCaption('x'.repeat(25), SCRIPT_STYLES[CaptionScript.LATIN], 10);
    expect(lines).toEqual(['x'.repeat(10), 'x'.repeat(10), 'x'.repeat(5)]);
  });
});

describe('assDocument', () => {
  const frame = { width: 720, height: 1280 };
  const cues = captionCues(
    [
      { startMs: 0, endMs: 2000, text: 'مرحبا بالعالم' },
      { startMs: 2000, endMs: 90_000, text: 'Hello {\\an8}' },
      { startMs: 3000, endMs: 4000, text: '😀' },
    ],
    '9:16',
    5000,
  );

  it('drops a caption with nothing left, and cuts one at the end of the video', () => {
    expect(cues).toHaveLength(2);
    expect(cues[1]?.endMs).toBe(5000);
  });

  it('writes one style for each script used, with the Arabic font and the right-to-left mark', () => {
    const document = assDocument(cues, '9:16', frame);
    expect(document).toContain('PlayResX: 720');
    expect(document).toContain('Style: arabic,Noto Sans Arabic,');
    expect(document).toContain('Style: latin,Noto Sans,');
    expect(document).toContain(
      'Dialogue: 0,0:00:00.00,0:00:02.00,arabic,,0,0,0,,\u200Fمرحبا بالعالم',
    );
    expect(document).toContain('0:00:05.00,latin');
  });

  it('puts no override block into any event, whatever the text held', () => {
    const events = assDocument(cues, '9:16', frame)
      .split('\n')
      .filter((line) => line.startsWith('Dialogue:'));
    expect(events.every((line) => !line.includes('{'))).toBe(true);
  });
});
