import {
  DIRECTION_MARKS,
  HAS_DIRECTION_MARK,
  LEADING_SIGN,
  LRI,
  PDI,
  RTL_LETTER,
  SIGNED_NUMBER,
} from '@/constants/bidi.constants';

/**
 * Keeps a formatted amount in reading order inside right-to-left text, where "-6.00 US$" was drawn as "$-6.00 US".
 *
 * An amount written with a Latin symbol becomes one left-to-right run. When the currency is written in Arabic
 * letters only the signed number is isolated, so the symbol stays where the language puts it. An unsigned
 * left-to-right amount is returned unchanged.
 */
export function isolateBidiAmount(amount: string): string {
  if (!HAS_DIRECTION_MARK.test(amount) && !LEADING_SIGN.test(amount)) {
    return amount;
  }
  const text = amount.replaceAll(DIRECTION_MARKS, '');
  return RTL_LETTER.test(text)
    ? text.replace(SIGNED_NUMBER, (number) => `${LRI}${number}${PDI}`)
    : `${LRI}${text}${PDI}`;
}
