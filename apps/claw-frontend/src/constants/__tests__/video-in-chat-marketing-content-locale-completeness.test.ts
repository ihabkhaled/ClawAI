import { describe, expect, it } from 'vitest';

import {
  VIDEO_IN_CHAT_MARKETING_CONTENT_BY_LOCALE,
  VIDEO_IN_CHAT_MARKETING_SEO_BY_LOCALE,
} from '@/constants/video-in-chat-marketing-content.constants';
import { Locale } from '@/enums/locale.enum';

function flatten(
  value: unknown,
  prefix = '',
  result: Record<string, string> = {},
): Record<string, string> {
  if (typeof value === 'string') {
    result[prefix] = value;
    return result;
  }
  if (typeof value !== 'object' || value === null) {
    return result;
  }
  for (const [key, child] of Object.entries(value)) {
    flatten(child, prefix === '' ? key : `${prefix}.${key}`, result);
  }
  return result;
}

const LOCALES = Object.values(Locale);
const NON_ENGLISH = LOCALES.filter((locale) => locale !== Locale.EN);
const english = flatten(VIDEO_IN_CHAT_MARKETING_CONTENT_BY_LOCALE[Locale.EN]);

// The page may name the chat models a user picks (Claude, GPT, Gemini); it never names a partner
// video or voice vendor.
const FORBIDDEN_VENDOR_NAMES = [
  'veo',
  'grok',
  'kling',
  'sora',
  'runway',
  'seedance',
  'elevenlabs',
  'eleven labs',
  'openai',
  'pika',
  'luma',
  'hailuo',
  'minimax',
];

describe('voice and video in chat marketing content', () => {
  it('has all 13 locales for the copy and the SEO text', () => {
    expect(Object.keys(VIDEO_IN_CHAT_MARKETING_CONTENT_BY_LOCALE).sort()).toEqual(
      [...LOCALES].sort(),
    );
    expect(Object.keys(VIDEO_IN_CHAT_MARKETING_SEO_BY_LOCALE).sort()).toEqual([...LOCALES].sort());
  });

  it.each(NON_ENGLISH)('%s has the same keys as English and no empty string', (locale) => {
    const flat = flatten(VIDEO_IN_CHAT_MARKETING_CONTENT_BY_LOCALE[locale]);

    expect(Object.keys(flat).sort()).toEqual(Object.keys(english).sort());
    for (const text of Object.values(flat)) {
      expect(text.trim().length).toBeGreaterThan(0);
    }
  });

  it.each(NON_ENGLISH)('%s is a real translation, not English under a localized URL', (locale) => {
    const flat = flatten(VIDEO_IN_CHAT_MARKETING_CONTENT_BY_LOCALE[locale]);
    const copied = Object.entries(flat).filter(
      ([key, text]) => text.length >= 25 && text === english[key],
    );

    expect(copied).toEqual([]);
    expect(VIDEO_IN_CHAT_MARKETING_SEO_BY_LOCALE[locale].title).not.toBe(
      VIDEO_IN_CHAT_MARKETING_SEO_BY_LOCALE[Locale.EN].title,
    );
  });

  it.each(LOCALES)('%s names no vendor or model', (locale) => {
    const text = Object.values(flatten(VIDEO_IN_CHAT_MARKETING_CONTENT_BY_LOCALE[locale]))
      .join(' ')
      .toLowerCase();
    const words = ` ${text.replaceAll(/[^\p{L}\p{N}]+/gu, ' ')} `;

    for (const name of FORBIDDEN_VENDOR_NAMES) {
      expect(words).not.toContain(` ${name} `);
    }
  });

  it.each(LOCALES)('%s states the 60 second limit in the intro and the scope note', (locale) => {
    const content = VIDEO_IN_CHAT_MARKETING_CONTENT_BY_LOCALE[locale];
    expect(content.intro).toMatch(/60|٦٠|۶۰/);
    expect(content.scopeNote).toMatch(/60|٦٠|۶۰/);
  });

  it('shows 4 steps, 2 kinds and 5 questions in every locale', () => {
    for (const locale of LOCALES) {
      const content = VIDEO_IN_CHAT_MARKETING_CONTENT_BY_LOCALE[locale];
      expect(content.steps).toHaveLength(4);
      expect(content.kinds).toHaveLength(2);
      expect(content.faq).toHaveLength(5);
    }
  });
});
