import { describe, expect, it } from 'vitest';

import {
  WATCHDOG_MATCH_PART_LABEL_KEYS,
  WATCHDOG_OUTCOME_GROUP_LABEL_KEYS,
  WATCHDOG_OUTCOME_LABEL_KEYS,
  WATCHDOG_OUTCOME_MEANING_KEYS,
} from '@/constants/watchdog-attack.constants';
import { Locale } from '@/enums/locale.enum';
import { SECURITY_WATCHDOG_TRANSLATIONS } from '@/lib/i18n/locales/security-watchdog-translations';
import { getDictionary } from '@/lib/i18n/translations';

function flatten(value: unknown, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
    if (typeof inner === 'string') {
      out[`${prefix}${key}`] = inner;
    } else {
      Object.assign(out, flatten(inner, `${prefix}${key}.`));
    }
  }
  return out;
}

const english = flatten(SECURITY_WATCHDOG_TRANSLATIONS[Locale.EN]);

describe('security-watchdog translations', () => {
  it('defines all 13 locales', () => {
    expect(Object.keys(SECURITY_WATCHDOG_TRANSLATIONS).sort()).toEqual(
      Object.values(Locale).sort(),
    );
  });

  it.each(Object.values(Locale))('%s has every key and no empty value', (locale) => {
    const flat = flatten(SECURITY_WATCHDOG_TRANSLATIONS[locale]);
    expect(Object.keys(flat).sort()).toEqual(Object.keys(english).sort());
    for (const [key, value] of Object.entries(flat)) {
      expect(value.trim(), `${locale}.${key}`).not.toBe('');
    }
  });

  it.each(Object.values(Locale).filter((locale) => locale !== Locale.EN))(
    '%s is a translation, not the English text',
    (locale) => {
      const flat = flatten(SECURITY_WATCHDOG_TRANSLATIONS[locale]);
      // Product names (Nginx, MCP, Postgres, Redis, Mongo) are deliberately kept in Latin script,
      // the same way `adminWebhooks` keeps "Webhook" untranslated in every locale.
      const technicalKeys = new Set([
        'admin.heartbeats.domains.NGINX',
        'admin.heartbeats.domains.MCP',
        'admin.heartbeats.domains.DB_POSTGRES',
        'admin.heartbeats.domains.DB_REDIS',
        'admin.heartbeats.domains.DB_MONGO',
        // fail2ban is a product name; the rest are words several languages share with English.
        'admin.explorer.actions.sourceName.fail2ban',
        'admin.explorer.actions.sourceName.host',
        'admin.explorer.col.message',
        'admin.explorer.col.source',
        'admin.explorer.col.status',
        'admin.explorer.facet.source',
        'admin.explorer.table.pagination',
        // Same word as English in some of these languages.
        'admin.pages.verdict.incident',
        'admin.pages.nav.actions',
        'admin.pages.facet.verdict',
        'admin.pages.nav.alerts',
        'admin.pages.alerts.occurrences',
        // File format names.
        'admin.operations.siemExport.cef',
        'admin.operations.siemExport.ocsf',
      ]);
      const copied = Object.entries(flat)
        .filter(([key, value]) => !technicalKeys.has(key) && value === english[key])
        .map(([key]) => key);
      expect(copied).toEqual([]);
    },
  );

  it.each(Object.values(Locale))('%s keeps the placeholders of the English text', (locale) => {
    const placeholders = (text: string): string[] => (text.match(/\{\w+\}/g) ?? []).sort();
    const flat = flatten(SECURITY_WATCHDOG_TRANSLATIONS[locale].admin.attack);
    for (const [key, value] of Object.entries(
      flatten(SECURITY_WATCHDOG_TRANSLATIONS[Locale.EN].admin.attack),
    )) {
      expect(placeholders(flat[key] ?? ''), `${locale}.${key}`).toEqual(placeholders(value));
    }
  });

  it('has a translation for every key the attack constants name', () => {
    const flat = flatten(SECURITY_WATCHDOG_TRANSLATIONS[Locale.EN].admin, 'adminWatchdog.');
    for (const keys of [
      WATCHDOG_OUTCOME_LABEL_KEYS,
      WATCHDOG_OUTCOME_MEANING_KEYS,
      WATCHDOG_OUTCOME_GROUP_LABEL_KEYS,
      WATCHDOG_MATCH_PART_LABEL_KEYS,
    ]) {
      for (const key of Object.values(keys)) {
        expect(flat[key], key).toBeDefined();
      }
    }
  });

  it.each(Object.values(Locale))('%s wires the copy into its dictionary', (locale) => {
    const dictionary = getDictionary(locale);
    const entry = SECURITY_WATCHDOG_TRANSLATIONS[locale];
    expect(dictionary.adminWatchdog).toBe(entry.admin);
    expect(dictionary.nav.adminSecurityWatchdog).toBe(entry.navigationLabel);
  });
});
