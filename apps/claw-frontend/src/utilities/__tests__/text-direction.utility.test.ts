import { describe, expect, it } from 'vitest';

import { TextDirection } from '@/enums/text-direction.enum';
import {
  hasRtlLetter,
  resolvePlainTextDirection,
  resolveTextDirection,
  splitDirectionLines,
  textFieldDirection,
} from '@/utilities/text-direction.utility';

// Sentences copied from the owner's phone screenshots (claw-ai.co/en, 2026-11-29):
// Arabic answers on the English UI were laid out left to right.
describe('resolveTextDirection — production sentences', () => {
  it.each([
    'ببساطة:',
    'يوم السبت 5 ديسمبر 2026، حدث ختامي اسمه Out of Time.',
    'الساعة 2 مساءً بتوقيت شرق أمريكا = 9 مساءً بتوقيت القاهرة.',
    'الأبواب تفتح قبلها 40 دقيقة، أي 8:20 مساءً بتوقيت القاهرة.',
    'فيه كشف عن Captain X، عرض موسيقي، ومكافأة سكن ذهبي لكل الحاضرين.',
    '(القاهرة = UTC+2 شتاءً، والحدث 7 مساءً UTC، فالنتيجة 9 مساءً.)',
    'Epic رسمياً ويعلن بداية 2017، حقبة بـ"نهاية" تصفه: `"The epic conclusion of all Fortnite Chapters begins December 5"`',
    'الكشف عن هوية Captain X الحقيقية وراء قناع Mega Chest',
    'مكافآت الحضور: Solid Gold Captain Outfit (من عدة خيارات عشوائية) + شاشة تحميل Out of Time',
    "تسجيل الدخول بين 9 صباحاً و3 عصراً يوم 5 ديسمبر = مكافآت ذهبية (Golden Umbrella، Gold Streak Wrap، Hope's Rucksack)",
    'اختبار ضغط للسيرفرات في 25 نوفمبر 2 مساءً، بمكافأة 80,000 XP في اليوم التالي',
    'و هل دا معناه انهظ',
  ])('reads right to left: %s', (sentence) => {
    expect(resolveTextDirection(sentence)).toBe(TextDirection.RTL);
  });

  it('is RTL when a Latin brand opens a mostly Arabic sentence', () => {
    expect(resolveTextDirection('Epic رسمياً ويعلن نهاية الحقبة')).toBe(TextDirection.RTL);
  });

  it('does not let inline code or URLs vote', () => {
    const quote = '`The epic conclusion of all Fortnite Chapters begins December 5`';
    expect(resolveTextDirection(`Epic تعلن ${quote}`)).toBe(TextDirection.RTL);
    expect(resolveTextDirection('https://www.fortnite.com/news/out-of-time هنا')).toBe(
      TextDirection.RTL,
    );
    expect(resolveTextDirection(quote)).toBeUndefined();
  });

  it('keeps an English sentence with one Arabic word left to right', () => {
    expect(
      resolveTextDirection('Epic Games has officially teased the end of an era, or نهاية.'),
    ).toBe(TextDirection.LTR);
  });

  it('is RTL when the first strong letter is RTL, however much English follows', () => {
    expect(resolveTextDirection('مع Solid Gold Captain Outfit and Golden Umbrella')).toBe(
      TextDirection.RTL,
    );
  });

  it('applies the 30% share when the first letter is Latin', () => {
    // 7 Latin + 3 Arabic letters = exactly 30%.
    expect(resolveTextDirection('abcdefg ابت')).toBe(TextDirection.RTL);
    expect(resolveTextDirection('abcdefgh ابت')).toBe(TextDirection.LTR);
  });

  it('returns undefined for text with no letters, including Arabic digits and punctuation', () => {
    for (const text of ['', '2026', '1:20 - 2:00 (80,000)', '٢٠٢٦ ، ؟', '[1][2].']) {
      expect(resolveTextDirection(text), text).toBeUndefined();
    }
  });

  it.each([
    ['Hebrew', 'שלום עולם, זה Fortnite'],
    ['Persian', 'این یک رویداد پایانی به نام Out of Time است'],
    ['Urdu', 'یہ آخری تقریب ہے جس کا نام Out of Time ہے'],
    ['presentation forms', '\uFEB3\uFEE0\uFE8E\uFEE1'],
    ['Hebrew presentation forms', '\uFB2A\uFB4F'],
  ])('supports %s', (_name, text) => {
    expect(resolveTextDirection(text)).toBe(TextDirection.RTL);
  });

  it('treats other scripts as left to right', () => {
    for (const text of ['Hello', 'Привет', '你好', 'สวัสดี', 'नमस्ते']) {
      expect(resolveTextDirection(text), text).toBe(TextDirection.LTR);
    }
    expect(hasRtlLetter('abc 123')).toBe(false);
    expect(hasRtlLetter('abc ا')).toBe(true);
  });
});

describe('plain-text lines', () => {
  const content = 'ببساطة:\nThis line is English.\n\n```\nconst اسم = 1;\n```\n2026';

  it('gives each line its own direction and keeps the text identical', () => {
    const lines = splitDirectionLines(content);
    expect(lines.map((line) => line.text).join('')).toBe(content);
    expect(lines.map((line) => line.direction)).toEqual([
      TextDirection.RTL,
      TextDirection.LTR,
      undefined,
      TextDirection.LTR,
      TextDirection.LTR,
      TextDirection.LTR,
      undefined,
    ]);
  });

  it('ignores fenced code when resolving the whole message', () => {
    expect(resolvePlainTextDirection('انظر\n```\nconst veryLongEnglishIdentifier = 1;\n```')).toBe(
      TextDirection.RTL,
    );
  });

  it('keeps the page direction on an empty text field', () => {
    expect(textFieldDirection('')).toBeUndefined();
    expect(textFieldDirection('و')).toBe('auto');
  });
});
