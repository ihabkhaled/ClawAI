import { describe, expect, it } from 'vitest';

import type { Locale } from '@/enums/locale.enum';
import { resolveTranslation } from '@/lib/i18n/translation-resolver';
import { getDictionary } from '@/lib/i18n/translations';
import { buildThreadPreviewSnippet } from '@/utilities/thread-preview-snippet.utility';

function translatorFor(locale: string) {
  return (key: string, params?: Record<string, string | number>): string =>
    resolveTranslation(getDictionary(locale as Locale), key, params);
}

const t = translatorFor('en');

describe('buildThreadPreviewSnippet', () => {
  it('returns null when model is null', () => {
    expect(buildThreadPreviewSnippet(null, null, t)).toBeNull();
    expect(buildThreadPreviewSnippet('openai', null, t)).toBeNull();
  });

  it('returns just the model when provider is null', () => {
    expect(buildThreadPreviewSnippet(null, 'gpt-4o-mini', t)).toBe('gpt-4o-mini');
  });

  it('returns provider + dot-separator + model when both are present', () => {
    expect(buildThreadPreviewSnippet('openai', 'gpt-4o-mini', t)).toBe('openai · gpt-4o-mini');
  });

  it('says "File tools" for a reply the platform wrote, never "CLAW · file-turn"', () => {
    expect(buildThreadPreviewSnippet('CLAW', 'file-turn', t)).toBe('File tools');
    expect(buildThreadPreviewSnippet('FILE_GENERATION', 'auto', t)).toBe('File tools');
  });

  it('says it in the page language', () => {
    expect(buildThreadPreviewSnippet('CLAW', 'file-turn', translatorFor('ar'))).toBe(
      'أدوات الملفات',
    );
  });
});
