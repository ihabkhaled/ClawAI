import { SETTING_UNIT_PLURALS } from '@/lib/i18n/locales/setting-unit-plural-translations';

/**
 * A setting value followed by its unit, agreeing with the number ("1 job", "2 مهمتان"). `unit` is the
 * server's English word, `unitLabel` the general word in the reader's language. A text value, such as a
 * model id, takes no unit.
 */
export function registryValueWithUnit(
  displayValue: string,
  value: unknown,
  unit: string,
  unitLabel: string,
  locale: string,
): string {
  if (typeof value !== 'number' || unitLabel === '') {
    return displayValue;
  }
  const category = new Intl.PluralRules(locale).select(value);
  const word = SETTING_UNIT_PLURALS.get(unit)?.[locale]?.[category] ?? unitLabel;
  // The minus stays with its number when the unit beside it is written right to left.
  const number = value < 0 ? `\u2066${displayValue}\u2069` : displayValue;
  return `${number} ${word}`;
}
