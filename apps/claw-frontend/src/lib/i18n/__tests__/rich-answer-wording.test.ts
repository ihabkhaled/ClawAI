import { describe, expect, it } from 'vitest';

import { Locale } from '@/enums/locale.enum';
import { fileStudioFa } from '@/lib/i18n/locales/file-studio/fa';
import { resolveTranslation } from '@/lib/i18n/translation-resolver';
import { getDictionary } from '@/lib/i18n/translations';
import { pluralText } from '@/utilities/plural-text.utility';

function t(locale: Locale): (key: string, params?: Record<string, string | number>) => string {
  const dictionary = getDictionary(locale);
  return (key, params) => resolveTranslation(dictionary, key, params);
}

describe('wording under an answer', () => {
  it.each(Object.values(Locale))('[%s] names the advertisement on a shared page', (locale) => {
    expect(t(locale)('chatShare.public.advertisement').trim()).not.toBe('');
  });

  it('[ar] says one and two seconds the Arabic way', () => {
    const line = (count: number): string =>
      pluralText(t(Locale.AR), Locale.AR, 'reasoningDuration.thoughtFor', count);
    expect(line(1)).toBe('فكّر لمدة ثانية واحدة');
    expect(line(2)).toBe('فكّر لمدة ثانيتين');
    expect(line(3)).toBe('فكّر لمدة 3 ثوانٍ');
  });

  it('[fa] writes the file card numbers with Latin digits', () => {
    expect(JSON.stringify(fileStudioFa)).not.toMatch(/[\u0660-\u0669\u06F0-\u06F9]/u);
  });
});
