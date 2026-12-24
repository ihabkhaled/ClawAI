import type { Locale } from '@/enums/locale.enum';
import { normalizeBrowserLocale, parseLocaleFromPathname } from '@/utilities/locale.utility';

/**
 * The language the page is shown in right now, as one of the 13 bare locale tags, or `null` when
 * there is no page to ask (a server render, a test with no DOM).
 *
 * The URL locale is authoritative (the same rule `LocaleProvider` follows) and it changes the
 * moment a language switch navigates, so it is read first: `<html lang>` is only written by an
 * effect after the new page committed. `<html lang>` (`zh-Hans` becomes `zh`) answers for a path
 * without a locale segment.
 */
export function readActiveAppLocale(): Locale | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const fromUrl = parseLocaleFromPathname(window.location.pathname);
  if (fromUrl !== null) {
    return fromUrl;
  }
  return normalizeBrowserLocale(document.documentElement.lang);
}
