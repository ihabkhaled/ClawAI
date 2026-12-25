/** Left-to-right isolate and its end. */
export const LRI = '\u2066';
export const PDI = '\u2069';
/** LRM, RLM and the Arabic letter mark, which `Intl` puts into Arabic and Persian money. */
export const DIRECTION_MARKS = /[\u200e\u200f\u061c]/gu;
export const HAS_DIRECTION_MARK = /[\u200e\u200f\u061c]/u;
export const RTL_LETTER = /(?=\p{L})[\p{Script=Arabic}\p{Script=Hebrew}]/u;
export const LEADING_SIGN = /^[+\-\u2212]/u;
export const SIGNED_NUMBER = /[+\-\u2212]?[\p{Nd}.,\u066b\u066c]+/u;
