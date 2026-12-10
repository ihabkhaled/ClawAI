import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { WATCHDOG_KINDS } from '@/constants/watchdog-kind.constants';
import { Locale } from '@/enums/locale.enum';
import { WATCHDOG_KIND_TRANSLATIONS } from '@/lib/i18n/locales/watchdog-kind-translations';
import { getWatchdogKindTitle } from '@/utilities/watchdog-kind-title.utility';

const CATALOG = path.resolve(__dirname, '../../../../claw-security-watchdog/src/catalog');
const KEY = /^ {2}'?([\w-]+)'?: \{$/;
const TITLE = /^ {4}title: (['"])(.+)\1,$/;

/** Kind and title pairs of one catalog file: each entry opens with its key, then names its title. */
function readTitles(source: string): [string, string][] {
  const lines = source.replaceAll(/title:\r?\n\s+/g, 'title: ').split(/\r?\n/);
  let kind = '';
  return lines.flatMap((line): [string, string][] => {
    kind = KEY.exec(line)?.[1] ?? kind;
    const title = TITLE.exec(line)?.[2];
    return title === undefined ? [] : [[kind, title]];
  });
}

describe('watchdog kind titles', () => {
  it('lists the kinds of the service catalog with its titles as the English names', () => {
    const entries = readdirSync(CATALOG)
      .filter((file) => file.endsWith('-detectors.ts'))
      .flatMap((file) => readTitles(readFileSync(path.join(CATALOG, file), 'utf8')));
    expect(Object.fromEntries(entries)).toEqual(WATCHDOG_KIND_TRANSLATIONS[Locale.EN]);
    expect(Object.keys(WATCHDOG_KIND_TRANSLATIONS[Locale.EN])).toEqual([...WATCHDOG_KINDS]);
  });

  it.each(Object.values(Locale))('names every kind in %s', (locale) => {
    const names = WATCHDOG_KIND_TRANSLATIONS[locale];
    expect(Object.keys(names)).toEqual([...WATCHDOG_KINDS]);
    expect(Object.values(names).every((name) => name.trim() !== '')).toBe(true);
    if (locale !== Locale.EN) {
      expect(names['attack-served']).not.toBe(
        WATCHDOG_KIND_TRANSLATIONS[Locale.EN]['attack-served'],
      );
    }
  });

  it('translates a known or joined kind and keeps an unknown one as it is', () => {
    const t = (key: string): string => `t:${key}`;
    expect(getWatchdogKindTitle(t, 'attack-served')).toBe('t:adminWatchdog.kinds.attack-served');
    expect(getWatchdogKindTitle(t, 'nope+path-sweep')).toBe('t:adminWatchdog.kinds.path-sweep');
    expect(getWatchdogKindTitle(t, 'nginx-scan')).toBe('nginx-scan');
    expect(getWatchdogKindTitle(t, 'constructor')).toBe('constructor');
  });
});
