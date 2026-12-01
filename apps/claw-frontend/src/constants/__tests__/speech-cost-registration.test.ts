import { describe, expect, it } from 'vitest';

import { PRIVATE_ROUTE_PREFIXES } from '@/constants/private-route-prefixes.constants';
import { ROUTES } from '@/constants/routes.constants';
import { SIDEBAR_NAV_ITEMS } from '@/constants/sidebar.constants';
import { Locale } from '@/enums/locale.enum';
import { Permission } from '@/enums/permission.enum';
import { getDictionary, getTranslation } from '@/lib/i18n/translations';
import { requiredPermissionForPath } from '@/utilities/route-permission.utility';

function flatten(value: unknown, prefix: string, out: Record<string, string>) {
  if (typeof value === 'string') {
    out[prefix] = value;
    return out;
  }
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    flatten(child, prefix === '' ? key : `${prefix}.${key}`, out);
  }
  return out;
}

const stringsOf = (locale: Locale): Record<string, string> =>
  flatten(getDictionary(locale).speechCosts, '', {});
const placeholdersOf = (text: string): string[] => (text.match(/\{\w+\}/g) ?? []).sort();

describe('platform speech-to-text costs registration', () => {
  it('gates the page on the permission its API checks', () => {
    expect(requiredPermissionForPath(ROUTES.ADMIN_SPEECH_COSTS)).toBe(Permission.ADMIN_USAGE_VIEW);
  });

  it('keeps the page out of search and links it from the admin menu', () => {
    expect(
      PRIVATE_ROUTE_PREFIXES.some((prefix) => ROUTES.ADMIN_SPEECH_COSTS.startsWith(prefix)),
    ).toBe(true);
    const links = SIDEBAR_NAV_ITEMS.flatMap((item) => item.children ?? []);
    expect(links.find((link) => link.href === ROUTES.ADMIN_SPEECH_COSTS)?.labelKey).toBe(
      'speechCosts.nav.adminSpeechCosts',
    );
    expect(getTranslation(Locale.EN, 'speechCosts.nav.adminSpeechCosts')).toBe('Speech costs');
  });

  it.each(Object.values(Locale).filter((locale) => locale !== Locale.EN))(
    'is translated into %s with the same placeholders',
    (locale) => {
      const english = stringsOf(Locale.EN);
      const translated = stringsOf(locale);
      expect(Object.keys(translated).sort()).toEqual(Object.keys(english).sort());
      for (const [key, text] of Object.entries(translated)) {
        expect(placeholdersOf(text), `${locale} ${key}`).toEqual(placeholdersOf(english[key]!));
      }
      // Product names stay as they are; everything else must not be left in English.
      const untranslated = Object.keys(english).filter(
        (key) => translated[key] === english[key] && !key.startsWith('sources.'),
      );
      expect(untranslated, locale).toEqual([]);
    },
  );
});
