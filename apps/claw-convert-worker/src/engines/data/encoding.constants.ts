/**
 * Old one-byte alphabets, tried in this order when two fit equally. Each is told from the next by what
 * its letters may not do (see `oddness`): Greek before Cyrillic, because Russian breaks Greek spelling.
 */
export const ALPHABET_ENCODINGS = [
  'windows-1256',
  'windows-1255',
  'windows-1253',
  'windows-1251',
  'koi8-r',
  'windows-1252',
  'windows-1254',
  'windows-1250',
] as const;

/**
 * East Asian encodings in the order they are tried, with the first bytes of the characters each lists as
 * common (and the lowest second byte): rare ones mean a wrong guess. Korean comes before Chinese,
 * because every Korean word is also some Chinese one. Thai fits much that is not Thai, so it is last.
 */
// invariant(wire): the level-one ranges of the character sets
export const COMMON_CHARS: ReadonlyMap<string, readonly [number, number, number]> = new Map([
  ['shift_jis', [0x88, 0x97, 0x40]],
  ['euc-kr', [0xb0, 0xfd, 0xa1]],
  ['euc-jp', [0xb0, 0xcf, 0xa1]],
  ['gb18030', [0xb0, 0xd7, 0xa1]],
  ['big5', [0xa4, 0xc6, 0x40]],
  ['windows-874', [0, 0xff, 0]],
]);

/** The detector's name for the ISO half of a Windows code page. */
export const WINDOWS_NAME: ReadonlyMap<string, string> = new Map([
  ['iso-8859-1', 'windows-1252'],
  ['iso-8859-2', 'windows-1250'],
  ['iso-8859-6', 'windows-1256'],
  ['iso-8859-7', 'windows-1253'],
  ['iso-8859-8', 'windows-1255'],
  ['iso-8859-9', 'windows-1254'],
]);

// invariant(math): text enough to tell an alphabet; the whole file is then decoded with it
export const ENCODING_SAMPLE_BYTES = 65_536;
// invariant(math): the detector's own scale is 0 to 100; from here on it has never been wrong
export const SURE_CONFIDENCE = 90;
// invariant(math): same scale; below this the detector is only guessing
export const WEAK_CONFIDENCE = 20;

/** One word is written in one of these. */
export const SCRIPTS = [
  /\p{Script=Latin}/u,
  /\p{Script=Arabic}/u,
  /\p{Script=Hebrew}/u,
  /\p{Script=Greek}/u,
  /\p{Script=Cyrillic}/u,
  /\p{Script=Thai}/u,
  /\p{Script=Hangul}/u,
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
];

/** Letters no word of the language has at that place. */
export const MISSPELT = [
  // A small letter before a capital, one of them accented or not Latin.
  /(?=\p{Ll}\p{Lu})(?:[^a-z].|.[^A-Z])/u,
  // Arabic: a closing letter inside a word, and the Urdu letters where Russian has its A.
  /[ةى]\p{L}|[ہۃ]/u,
  // Hebrew: a closing letter inside a word, a point with no letter.
  /[ךםןףץ][א-ת]|^\p{M}/u,
  // Greek: a closing sigma inside a word, letters almost no word has.
  /ς\p{L}|[ΰΐ]/u,
  // Letters of Icelandic and Slovak that stand where Turkish and French have common ones.
  /[ÐÞðþŔŕĹĺ]/u,
  // `ñ` read as the Polish `ń`, which never stands before a vowel; `ş` and `ą` read as ordinals.
  /ń[aeiouáéíóú]|[ªº¹µ]\p{L}|\p{L}{2}[ªº¹µ]/iu,
];

/** Signs that belong next to a word. Any other sign there is a letter of another alphabet. */
export const PUNCTUATION = /[“”„‘’‚–—…«»•·€™®©°،؛؟ـ\u00A0\u200C\u200D]/gu;

/** A word, with whatever strange signs stand in it. */
// Plain ASCII is the point.
// eslint-disable-next-line no-control-regex
export const WORD = /(?:[\p{L}\p{M}]|[^\p{L}\p{M}\u0000-\u007F])+/gu;
