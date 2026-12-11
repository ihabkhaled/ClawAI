import type { TranslateFunction } from '@/types/i18n.types';

/** The label for a word the service sent; the word itself when this page does not know it. */
export function getWatchdogWordLabel(
  t: TranslateFunction,
  labelKeys: Readonly<Record<string, string>>,
  word: string,
): string {
  const key = Object.hasOwn(labelKeys, word) ? labelKeys[word] : undefined;
  return key === undefined ? word : t(key);
}
