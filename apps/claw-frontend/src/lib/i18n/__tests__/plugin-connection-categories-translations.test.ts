import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { PLUGIN_CONNECTION_CATEGORIES } from '@/constants/plugin-connections.constants';
import { Locale } from '@/enums/locale.enum';

import { PLUGIN_CONNECTION_CATEGORIES_TRANSLATIONS } from '../locales/plugin-connection-categories-translations';

const LOCALES = Object.values(Locale);
const SEEDS_DIR = resolve(
  __dirname,
  '../../../../../claw-plugin-service/src/modules/admin-curation/constants/platform-seeds',
);
const ENGLISH = PLUGIN_CONNECTION_CATEGORIES_TRANSLATIONS[Locale.EN];

describe('connection category translations', () => {
  it('covers all 13 languages', () => {
    expect(LOCALES).toHaveLength(13);
    expect(Object.keys(PLUGIN_CONNECTION_CATEGORIES_TRANSLATIONS).sort()).toEqual(
      [...LOCALES].sort(),
    );
  });

  it.each(LOCALES)('%s has a real label for every category and no extras', (locale) => {
    const labels = PLUGIN_CONNECTION_CATEGORIES_TRANSLATIONS[locale];
    expect(Object.keys(labels).sort()).toEqual([...PLUGIN_CONNECTION_CATEGORIES].sort());
    for (const key of PLUGIN_CONNECTION_CATEGORIES) {
      expect(labels[key].trim().length).toBeGreaterThan(0);
      expect(labels[key]).not.toBe(key);
    }
  });

  it.each(LOCALES.filter((locale) => locale !== Locale.EN))(
    '%s is not a copy of the English labels',
    (locale) => {
      const labels = PLUGIN_CONNECTION_CATEGORIES_TRANSLATIONS[locale];
      const same = PLUGIN_CONNECTION_CATEGORIES.filter((key) => labels[key] === ENGLISH[key]);
      // Words that are the same in many languages (Cloud, Design, CI/CD, Database) may match.
      expect(same.length).toBeLessThan(PLUGIN_CONNECTION_CATEGORIES.length / 2);
    },
  );

  it('has a label for every category the server platform seeds send', () => {
    const sent = new Set<string>();
    for (const file of readdirSync(SEEDS_DIR).filter((name) => name.endsWith('.seeds.ts'))) {
      const source = readFileSync(resolve(SEEDS_DIR, file), 'utf8');
      for (const match of source.matchAll(/category: '([a-z][a-z0-9-]*)'/g)) {
        sent.add(match[1] ?? '');
      }
    }
    expect(sent.size).toBeGreaterThan(10);
    expect(
      [...sent].filter((key) => !(PLUGIN_CONNECTION_CATEGORIES as readonly string[]).includes(key)),
    ).toEqual([]);
  });
});
