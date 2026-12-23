import { describe, expect, it } from 'vitest';

import { HARNESS_ACTOR_NAME_KEYS, HARNESS_STAGE_RULES } from '@/constants/harness-stage.constants';
import { HarnessStageText } from '@/enums/harness-stage-text.enum';
import { Locale } from '@/enums/locale.enum';
import { getDictionary } from '@/lib/i18n/translations';

const KEYS = Object.values(HarnessStageText);
const EN = getDictionary(Locale.EN).harnessStage;

function placeholders(value: string): string[] {
  return [...value.matchAll(/\{(\w+)\}/gu)].map((match) => match[1] ?? '').sort();
}

// Words that are the same in other languages on purpose: a product name, "URL", "Query", a loan word.
const KEPT: ReadonlySet<string> = new Set([
  HarnessStageText.ActorAgenticTools,
  HarnessStageText.ActorOrchestration,
  HarnessStageText.ToolFetchDetail,
  HarnessStageText.ToolSearchDetail,
]);

const SCRIPTS: Readonly<Record<string, RegExp>> = {
  [Locale.AR]: /[\u0600-\u06FF]/u,
  [Locale.FA]: /[\u0600-\u06FF]/u,
  [Locale.HI]: /[\u0900-\u097F]/u,
  [Locale.JA]: /[\u3040-\u30FF\u4E00-\u9FFF]/u,
  [Locale.TH]: /[\u0E00-\u0E7F]/u,
  [Locale.ZH]: /[\u4E00-\u9FFF]/u,
  [Locale.RU]: /[\u0400-\u04FF]/u,
};

describe('harnessStage translations', () => {
  it.each(Object.values(Locale))(
    '%s has every key and the same placeholders as English',
    (locale) => {
      const words = getDictionary(locale).harnessStage;
      expect(Object.keys(words).sort()).toEqual([...KEYS].sort());
      for (const key of KEYS) {
        expect(typeof words[key], `${locale}.${key}`).toBe('string');
        expect(words[key].trim().length, `${locale}.${key}`).toBeGreaterThan(0);
        expect(placeholders(words[key]), `${locale}.${key}`).toEqual(placeholders(EN[key]));
      }
    },
  );

  it.each(Object.values(Locale).filter((locale) => locale !== Locale.EN))(
    '%s is a real translation: no line is the English text left in place',
    (locale) => {
      const words = getDictionary(locale).harnessStage;
      const untranslated = KEYS.filter((key) => !KEPT.has(key) && words[key] === EN[key]);
      expect(untranslated).toEqual([]);
    },
  );

  it.each(Object.entries(SCRIPTS))('%s is written in its own script', (code, script) => {
    const words = getDictionary(code as Locale).harnessStage;
    const outsideScript = KEYS.filter((key) => !KEPT.has(key) && !script.test(words[key]));
    expect(outsideScript).toEqual([]);
  });

  it('every rule points at a key the dictionary has', () => {
    for (const rule of HARNESS_STAGE_RULES) {
      expect(KEYS).toContain(rule.labelKey);
      for (const detail of rule.details ?? []) {
        expect(KEYS).toContain(detail.key);
        for (const extra of detail.extra ?? []) {
          expect(KEYS).toContain(extra.key);
        }
      }
    }
    for (const key of Object.values(HARNESS_ACTOR_NAME_KEYS)) {
      expect(KEYS).toContain(key);
    }
  });

  it('every word of the dictionary is used by a rule or an actor name', () => {
    const used = new Set<string>(Object.values(HARNESS_ACTOR_NAME_KEYS));
    for (const rule of HARNESS_STAGE_RULES) {
      used.add(rule.labelKey);
      for (const detail of rule.details ?? []) {
        used.add(detail.key);
        for (const extra of detail.extra ?? []) {
          used.add(extra.key);
        }
      }
    }
    expect(KEYS.filter((key) => !used.has(key))).toEqual([]);
  });
});
