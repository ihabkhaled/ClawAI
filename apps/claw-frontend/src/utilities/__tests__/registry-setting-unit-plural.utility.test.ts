import { describe, expect, it } from 'vitest';

import { Locale } from '@/enums/locale.enum';
import { registryValueWithUnit } from '@/utilities/registry-setting-unit-plural.utility';
import { registryUnitLabel } from '@/utilities/registry-settings-text.utility';

const unitFor = (unit: string, value: number | string, locale: string): string =>
  registryValueWithUnit(String(value), value, unit, registryUnitLabel(unit, locale), locale);

describe('a setting value with its unit', () => {
  // The Media tools page read "1 jobs", "1 remakes" and "gemini-decision-2 model".
  it('agrees with the number', () => {
    expect(unitFor('jobs', 1, 'en')).toBe('1 job');
    expect(unitFor('jobs', 4, 'en')).toBe('4 jobs');
    expect(unitFor('remakes', 1, 'en')).toBe('1 remake');
    expect(unitFor('pixels high', 1, 'en')).toBe('1 pixel high');
    expect(unitFor('jobs', 1, 'de')).toBe('1 Auftrag');
    expect(unitFor('jobs', 2, 'ru')).toBe('2 задачи');
    expect(unitFor('jobs', 5, 'ru')).toBe('5 задач');
    expect(unitFor('jobs', 21, 'ru')).toBe('21 задача');
    expect(unitFor('jobs', 2, 'ar')).toBe('2 مهمتان');
    expect(unitFor('jobs', 4, 'ar')).toBe('4 مهام');
    expect(unitFor('jobs', 12, 'ar')).toBe('12 مهمة');
    expect(unitFor('jobs', 1, 'ja')).toBe('1 ジョブ');
  });

  it('has a singular for every counted unit in every language that needs one', () => {
    const units = ['seconds', 'jobs', 'shots', 'cents', 'clips', 'rows', 'tokens', 'CPUs'];
    for (const unit of units) {
      for (const locale of [Locale.EN, Locale.DE, Locale.ES, Locale.FR, Locale.IT, Locale.PT]) {
        expect(unitFor(unit, 1, locale), `${unit} ${locale}`).toMatch(/^1 \S/u);
      }
    }
  });

  it('writes a text value, such as a model id, without a unit', () => {
    expect(unitFor('model', 'gemini-decision-2', 'en')).toBe('gemini-decision-2');
    expect(unitFor('model', 'gemini-decision-2', 'ar')).toBe('gemini-decision-2');
  });

  it('keeps a symbol unit and a unit with no forms as they are', () => {
    expect(unitFor('%', 1, 'en')).toBe('1 %');
    expect(unitFor('', 1, 'en')).toBe('1');
  });

  it('keeps the minus on its number beside a right-to-left unit', () => {
    expect(unitFor('seconds', -3, 'ar')).toContain('\u2066-3\u2069');
  });
});
