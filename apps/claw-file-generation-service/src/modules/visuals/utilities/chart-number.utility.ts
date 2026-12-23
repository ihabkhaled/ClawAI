import { AXIS_SHORT_FROM } from '../constants/visual.constants';
import { VISUAL_TRANSLATIONS } from '../visuals-translations';

/** The app language a picture asked for, or English. */
export function visualLanguage(locale = 'en'): keyof typeof VISUAL_TRANSLATIONS {
  const tag = locale.slice(0, 2).toLowerCase();
  return Object.hasOwn(VISUAL_TRANSLATIONS, tag) ? (tag as keyof typeof VISUAL_TRANSLATIONS) : 'en';
}

function write(value: number, locale: string | undefined, options: object): string {
  const format = new Intl.NumberFormat(`${visualLanguage(locale)}-u-nu-latn`, options);
  return format.format(value);
}

/** A value as written on the picture: four decimals, or four digits of a smaller one; no noise. */
export function formatValue(value: number, locale?: string): string {
  const magnitude = value === 0 ? 0 : Math.floor(Math.log10(Math.abs(value)));
  const maximumFractionDigits = Math.min(100, Math.max(4, 3 - magnitude));
  return write(value, locale, { maximumFractionDigits, useGrouping: 'min2' });
}

/** "2.4B" in the words of the language, for places where the whole number has no room. */
export function shortValue(value: number, locale?: string): string {
  return write(value, locale, { notation: 'compact', maximumFractionDigits: 2 });
}

/** The numbers of one axis: short ones when they are large, unless two of them would look the same. */
export function axisValues(ticks: readonly number[], locale?: string): string[] {
  const full = ticks.map((tick) => formatValue(tick, locale));
  if (ticks.every((tick) => Math.abs(tick) < AXIS_SHORT_FROM)) {
    return full;
  }
  const short = ticks.map((tick) => shortValue(tick, locale));
  return new Set(short).size === ticks.length ? short : full;
}
