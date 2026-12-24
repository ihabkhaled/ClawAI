/** Tatweel, zero-width and bidi marks, then the vowel points of Arabic and Hebrew. */
export const FILE_IGNORED_MARKS =
  /\u0640|\u200B|\u200E|\u200F|[\u202A-\u202E\u2066-\u2069]|\p{Mn}(?<=[\p{scx=Arabic}\p{sc=Hebrew}])/gu;
export const FILE_JOINERS = /\u200C|\u200D/gu;
export const FILE_LATIN_DIACRITICS = /[\u0300-\u036F]/gu;
/** One letter in Franco-Arabic: "da3'atha" is "daghatha". */
export const FILE_FRANCO_GHAIN = /3['’`](?=[a-z])/gu;
export const FILE_LETTER_FOLDS: ReadonlyMap<string, string> = new Map([
  ['ک', 'ك'],
  ['ی', 'ي'],
  ['ى', 'ي'],
  ['أ', 'ا'],
  ['إ', 'ا'],
  ['آ', 'ا'],
  ['ة', 'ه'],
]);
export const FILE_FOLDABLE_LETTERS = /[کیىأإآة]/gu;
export const FILE_EASTERN_DIGITS = /[\u0660-\u0669\u06F0-\u06F9]/gu;

/** Scripts written without spaces, or with particles glued on: no word boundary to ask for. */
export const FILE_UNSPACED_SCRIPT =
  /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}\p{sc=Thai}]/u;
export const FILE_LATIN_TERM = /^[\x20-\x7E]+$/u;
/** Not only a-z: "đoc" and "yazı" do not end at their plain letters. */
export const FILE_LATIN_WORD_CHAR = /[\p{sc=Latin}0-9_]/u;
export const FILE_ANY_WORD_CHAR = /[\p{L}\p{M}\p{N}_]/u;
/** Arabic and Hebrew glue "and", "to", "as", "the" to the next word. */
export const FILE_CLITICS = /^(?:[وفبلك]{0,2}(?:ال)?|לל|[והלבמשכ]{1,2})$/u;
export const FILE_SEMITIC_SCRIPT = /[\p{sc=Arabic}\p{sc=Hebrew}]/u;
// invariant(protocol): the longest glued Arabic or Hebrew prefix chain
export const FILE_MAX_CLITIC_CHARS = 5;
// invariant(protocol): how far back the word before a format name is read
export const FILE_LOOK_BEHIND_CHARS = 16;
/**
 * "لا خليها png", "no, make it png": an answer to what was made, then the new request. A "no" with
 * neither a comma nor an order after it is a refusal ("no pdf").
 */
export const FILE_CORRECTION =
  /^(?:(?:لا|لاء|no|nope|nah|non|nein|nee|nej|не|нет|ні|nie|hayır|नहीं|नही|いや|不|不是)\s*[,،，、]\s*|لاء?\s+(?=(?:خلي|حول|هات|اعمل|ابعت|نزل|طلع|حط|صغر|عايز|عاوز|بدي|سوي)))/u;
/** Nobody can tell from "pdf" or "png pls" which language is spoken. */
export const FILE_UNKNOWN_LANGUAGE = 'und';
/** "make it وورد" is not an English message, whichever words around it are. */
export const FILE_NOT_LATIN = /(?=\p{L})\P{Script=Latin}/u;
/** Which language a correction is in. "no" is one in too many of them. */
export const FILE_CORRECTION_LANGUAGES: ReadonlyMap<string, string> = new Map([
  ['لا', 'ar'],
  ['لاء', 'ar'],
  ['non', 'fr'],
  ['nein', 'de'],
  ['nee', 'nl'],
  ['nej', 'sv'],
  ['нет', 'ru'],
  ['ні', 'uk'],
  ['nie', 'pl'],
  ['hayır', 'tr'],
  ['नहीं', 'hi'],
  ['नही', 'hi'],
  ['いや', 'ja'],
  ['不', 'zh'],
  ['不是', 'zh'],
]);
/** Two letters of a format name typed in the wrong order: "wrod", "ecxel". */
export const FILE_SWAPPABLE_NAMES: readonly string[] = [
  'word',
  'excel',
  'powerpoint',
  'spreadsheet',
  'docx',
  'xlsx',
  'pptx',
  'jpeg',
];
export const FILE_LATIN_WORDS = /[a-z]{4,}/gu;
export const FILE_WORD_GAP = /[\s"'(.-]+/u;
