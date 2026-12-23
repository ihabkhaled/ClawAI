import { afterEach, describe, expect, it } from 'vitest';

import { Locale } from '@/enums/locale.enum';
import { readActiveAppLocale } from '@/utilities/app-language.utility';

function showPage(path: string, htmlLang: string): void {
  window.history.pushState({}, '', path);
  document.documentElement.lang = htmlLang;
}

describe('readActiveAppLocale', () => {
  afterEach(() => {
    window.history.pushState({}, '', '/');
    document.documentElement.lang = '';
  });

  it.each(Object.values(Locale))('reads %s from the address of the page', (locale) => {
    showPage(`/${locale}/chat/abc`, 'en');
    expect(readActiveAppLocale()).toBe(locale);
  });

  it('follows the address at once after a client-side language switch, before <html lang> is rewritten', () => {
    showPage('/en/chat/abc', 'en');
    expect(readActiveAppLocale()).toBe(Locale.EN);

    // The switch navigates; the provider's effect writes <html lang> only after the new page committed.
    window.history.pushState({}, '', '/ar/chat/abc');
    expect(document.documentElement.lang).toBe('en');
    expect(readActiveAppLocale()).toBe(Locale.AR);
  });

  it('falls back to <html lang> on a path with no locale segment, as the bare tag (zh-Hans is zh)', () => {
    showPage('/chat/abc', 'zh-Hans');
    expect(readActiveAppLocale()).toBe(Locale.ZH);
  });

  it('is null when neither the address nor <html lang> names a supported language', () => {
    showPage('/chat/abc', 'xx');
    expect(readActiveAppLocale()).toBeNull();
  });
});
