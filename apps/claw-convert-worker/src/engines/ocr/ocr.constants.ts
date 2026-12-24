import { FileFormat, FileOpType } from '@claw/shared-types';

import { OcrScript } from './ocr.enum';
import type { OcrDigitLayerShape, OcrNeighbour } from './ocr.types';

export const LETTER = /\p{L}/gu;
export const NON_LATIN_LETTER = /(?!\p{Script=Latin})\p{L}/u;

export const OCR_IMAGE_INPUTS: ReadonlySet<FileFormat> = new Set([
  FileFormat.PNG,
  FileFormat.JPG,
  FileFormat.WEBP,
  FileFormat.GIF,
  FileFormat.TIFF,
  FileFormat.HEIC,
]);

export const OCR_TABLE_OUTPUTS: ReadonlySet<FileFormat> = new Set([
  FileFormat.XLSX,
  FileFormat.CSV,
]);

export const OCR_OUTPUTS: ReadonlySet<FileFormat> = new Set([
  FileFormat.TXT,
  FileFormat.MD,
  FileFormat.DOCX,
  FileFormat.PDF,
  ...OCR_TABLE_OUTPUTS,
]);

export const OCR_OPS: ReadonlySet<FileOpType> = new Set([
  FileOpType.PAGES,
  FileOpType.MERGE,
  FileOpType.METADATA,
]);

/** Languages loaded together for one script; also the order scripts are tried when unsure. */
export const SCRIPT_LANGUAGES: ReadonlyMap<OcrScript, readonly string[]> = new Map([
  [OcrScript.LATIN, ['eng', 'fra', 'deu', 'spa', 'por', 'ita']],
  [OcrScript.ARABIC, ['ara', 'fas', 'urd', 'eng']],
  [OcrScript.HAN, ['chi_sim', 'chi_tra', 'eng']],
  [OcrScript.JAPANESE, ['jpn', 'eng']],
  [OcrScript.CYRILLIC, ['rus', 'eng']],
  [OcrScript.DEVANAGARI, ['hin', 'eng']],
  [OcrScript.THAI, ['tha', 'eng']],
  [OcrScript.HEBREW, ['heb', 'eng']],
  [OcrScript.BENGALI, ['ben', 'eng']],
  [OcrScript.KOREAN, ['kor', 'eng']],
]);

/** Letters Urdu has and Arabic and Persian do not. */
const URDU_LETTER = /[\u0679\u0688\u0691\u06BA\u06BE\u06C1\u06D2]/gu;
// invariant(math): shares and lengths that tell one written language from another
const URDU_SHARE = 0.03;
const ARABIC_SHARE = 0.15;
// invariant(math): word lengths and accent shares measured on Vietnamese text, not a limit
const VIETNAMESE = { MIN_WORDS: 5, MAX_MEAN_LETTERS: 4.3, MIN_ACCENTED_SHARE: 0.2 } as const;

function looksUrdu(text: string): boolean {
  const letters = text.match(LETTER)?.length ?? 0;
  return (text.match(URDU_LETTER)?.length ?? 0) > letters * URDU_SHARE;
}

/** The article, the feminine ending and the hamza letters: common in Arabic, absent from Persian. */
function looksArabic(text: string): boolean {
  const words = text.match(/[\p{Script=Arabic}\p{M}]+/gu) ?? [];
  const marked = words.filter((word) => /^[وبف]?(?:ال|لل)|[ةأإ]/u.test(word)).length;
  return marked > words.length * ARABIC_SHARE;
}

/** Vietnamese writes syllables: short words, many with an accent, whatever letters were read. */
function looksVietnamese(text: string): boolean {
  const words = text.match(/\p{L}+/gu) ?? [];
  const letters = words.reduce((sum, word) => sum + word.length, 0);
  const accented = words.filter((word) => /[^a-z]/iu.test(word)).length;
  return (
    words.length >= VIETNAMESE.MIN_WORDS &&
    letters / words.length < VIETNAMESE.MAX_MEAN_LETTERS &&
    accented / words.length >= VIETNAMESE.MIN_ACCENTED_SHARE
  );
}

/**
 * Languages tesseract reads, sure of itself, with the letters of a neighbour when both are loaded: a
 * page that looks like one is read again with its own data. `isCertain`: the letters belong to no
 * other language here, so when neither reading is good the language is refused by name.
 */
export const NEIGHBOUR_LANGUAGES: ReadonlyMap<OcrScript, readonly OcrNeighbour[]> = new Map([
  [
    OcrScript.LATIN,
    [
      {
        name: 'Vietnamese',
        language: 'vie',
        isCertain: false,
        isForTables: false,
        matches: looksVietnamese,
      },
    ],
  ],
  [
    OcrScript.ARABIC,
    [
      {
        name: 'Urdu',
        language: 'urd',
        isCertain: true,
        isForTables: false,
        matches: looksUrdu,
      },
      // With Persian and Urdu loaded too, one number in ten of a table comes out wrong.
      {
        name: 'Arabic',
        language: 'ara',
        isCertain: false,
        isForTables: true,
        matches: looksArabic,
      },
    ],
  ],
]);

/** The languages written with Arabic or Persian digits. */
export const ARABIC_DIGIT_LANGUAGES = ['ara', 'fas', 'urd'] as const;
/** Names tesseract's script detection uses for the scripts above. */
export const OSD_SCRIPTS: ReadonlyMap<string, OcrScript> = new Map([
  ['Latin', OcrScript.LATIN],
  ['Fraktur', OcrScript.LATIN],
  ['Arabic', OcrScript.ARABIC],
  ['Han', OcrScript.HAN],
  ['Japanese', OcrScript.JAPANESE],
  ['Hiragana', OcrScript.JAPANESE],
  ['Katakana', OcrScript.JAPANESE],
  ['Cyrillic', OcrScript.CYRILLIC],
  ['Devanagari', OcrScript.DEVANAGARI],
  ['Thai', OcrScript.THAI],
  ['Hebrew', OcrScript.HEBREW],
  ['Bengali', OcrScript.BENGALI],
  ['Hangul', OcrScript.KOREAN],
  ['Korean', OcrScript.KOREAN],
]);

/** Scripts tesseract can name that the image has no language data for. */
export const UNSUPPORTED_SCRIPT_NAMES: ReadonlySet<string> = new Set([
  'Greek',
  'Armenian',
  'Georgian',
  'Gujarati',
  'Gurmukhi',
  'Kannada',
  'Khmer',
  'Lao',
  'Malayalam',
  'Myanmar',
  'Oriya',
  'Sinhala',
  'Tamil',
  'Telugu',
  'Tibetan',
  'Ethiopic',
  'Syriac',
  'Thaana',
]);

// invariant(math): below this, tesseract's own script guess is noise
export const OSD_MIN_SCRIPT_CONFIDENCE = 1;
// invariant(math): below this, tesseract's own page orientation guess is noise
export const OSD_MIN_ORIENTATION_CONFIDENCE = 2;
// invariant(math): narrower images are doubled, small glyphs are where recognition fails
export const UPSCALE_BELOW_PX = 1000;
// invariant(math): lowest raster density still readable; a page too big even for this is refused
export const MIN_RASTER_DPI = 150;
// invariant(math): PostScript points per inch
export const POINTS_PER_INCH = 72;
// invariant(wire): quality of the page picture inside a searchable PDF
export const PAGE_JPEG_QUALITY = 90;
export const WHITE = 255;
/** Paper where the ruling between two columns was: no eye sees it, and no number goes across it. */
export const RULED = 254;
// invariant(math): gray level under which a pixel counts as ink once the paper is white
export const INK_THRESHOLD = 160;
// invariant(math): photos of tables are read at up to this width; letters are large enough well below it
export const TABLE_MAX_WIDTH_PX = 2400;
// invariant(math): how light, desk and dark fills are told apart, in patches of SIZE_PX and gray levels
export const CELL = {
  SIZE_PX: 8,
  /** Paper is this near to every letter; a dark row is narrower than the second one. */
  PAPER_REACH: 3,
  LIGHT_REACH: 32,
  /** A dark area at least twice this wide, and one patch more, is a fill. */
  FILL_REACH: 2,
  TONE_STEP: 10,
  MAX_FLAT_DEVIATION: 10,
  DARKER_THAN_SHEET: 0.85,
  DARK_BELOW: 128,
  LIGHT_INK: 0.98,
  /** Shares of the light that falls there: a dark fill, and a fill with light words on it. */
  DARK_SHARE: 0.5,
  WORDS_SHARE: 0.8,
  PAPER_SHARE: 0.75,
} as const;
// invariant(math): a photo is tilted by at most this much; steps and width of the search for its tilt
export const TILT = {
  MAX_DEGREES: 10,
  MIN_DEGREES: 0.2,
  ROUGH_STEP: 0.5,
  FINE_STEP: 0.1,
  WIDTH_PX: 900,
} as const;
// invariant(math): the soft edge a ruling leaves in a photo, painted over with it
export const RULE_BLUR_PX = 3;
// invariant(math): a ruling line is thinner than this; thicker dark areas are filled cells
export const RULE_MAX_THICKNESS_PX = 12;
// invariant(math): shortest run treated as a ruling line, in pixels
export const RULE_MIN_LENGTH_PX = 80;
// invariant(math): shortest horizontal ruling as a share of the width
export const RULE_MIN_WIDTH_SHARE = 0.1;
// invariant(math): how cells are cut out for the digit reader, in heights of a digit; it was taught with these
export const LINE = {
  HEIGHT_PX: 32,
  MIN_WIDTH_PX: 16,
  MIN_PIECE_PX: 3,
  /** Lighter than ink and still not paper. */
  FAINT: 215,
  /** Part of the pieces that are lower than a letter. */
  HIGH_SHARE: 0.9,
  TALL: 0.45,
  TOO_TALL: 3,
  ROW_STEP: 0.6,
  REACH: 1.1,
  GAP: 1.1,
  MIN_SIZE: 0.75,
  MAX_SIZE: 1.5,
  /** What is cut out: high enough for marks above and below the digits. */
  WINDOW: 1.7,
  MARGIN: 0.3,
} as const;
/**
 * What the digit reader can tell apart, in the order of its answers; `x` is anything else, a letter
 * for one. Arabic and Persian share seven digits, so only three have a Persian one of their own.
 */
export const DIGIT_TOKENS = [...'٠١٢٣٤٥٦٧٨٩۴۵۶0123456789٫٬.,/-:%+() x'];
// invariant(math): the steps of the digit reader; train.py has the same ones and gives the weights
export const DIGIT_LAYERS: readonly OcrDigitLayerShape[] = [
  { outputs: 12, high: 3, wide: 3, pad: 1, poolHigh: 2, poolWide: 2 },
  { outputs: 24, high: 3, wide: 3, pad: 1, poolHigh: 2, poolWide: 1 },
  { outputs: 32, high: 3, wide: 3, pad: 1, poolHigh: 2, poolWide: 1 },
  { outputs: 48, high: 3, wide: 3, pad: 1, poolHigh: 2, poolWide: 1 },
  { outputs: 64, high: 2, wide: 3, pad: 0, poolHigh: 1, poolWide: 1 },
  { outputs: 64, high: 1, wide: 1, pad: 0, poolHigh: 1, poolWide: 1, isContext: true },
  { outputs: 64, high: 1, wide: 5, pad: 0, poolHigh: 1, poolWide: 1 },
  { outputs: DIGIT_TOKENS.length + 1, high: 1, wide: 1, pad: 0, poolHigh: 0, poolWide: 0 },
];
/** What each token means, by position: a 4 is one in every script, and a mark is told by the digits around it. */
const MEANINGS =
  '\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669\u0664\u0665\u0666\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669\u066B\u066B\u066B\u066B/-:%+() x';
/** The same for the answers of the reader, where 0 is "nothing new" and the first token is 1. */
export const DIGIT_MEANING: readonly number[] = [
  0,
  // A space means nothing: `12 345` is as sure as `12345`.
  ...[...MEANINGS].map((token) => (token === ' ' ? 0 : DIGIT_TOKENS.indexOf(token) + 1)),
];
export const SPACE_TOKEN = DIGIT_TOKENS.indexOf(' ') + 1;
/** Anything that is no digit and no mark of a number. */
export const OTHER_TOKEN = 'x';
// invariant(math): how a line of digits is taken for a number, and a page for one with Arabic digits
export const DIGIT_READING = {
  /** Lines looked at before a page counts as one without Arabic digits. */
  SAMPLE: 60,
  MIN_DIGITS: 3,
  /** One number in this many is in Arabic digits. */
  MIN_SHARE: 4,
  CLEAR: 0.9,
  /** Below this the reader has seen something else. */
  READABLE: 0.2,
  /** Longer lines, in heights of a digit, are no number. */
  MAX_WIDTH: 24,
  /** Paper kept around a word, in its heights. */
  EDGE: 0.15,
  GROUP: 3,
  SURE_MARK: 0.9,
} as const;
/** Letters only one of the two languages has. */
export const PERSIAN_LETTER = /[\u067E\u0686\u0698\u06A9\u06AF\u06CC]/gu;
export const ARABIC_LETTER = /[\u0623\u0625\u0629\u0643\u0649\u064A]/gu;
export const PERSIAN_ONLY = /[\u06F4-\u06F6]/u;
export const ARABIC_ONLY = /[\u0664-\u0666]/u;
/** How every spreadsheet program names a column: A to Z, then AA. */
export const LETTERS = 26;
export const FIRST_LETTER = 65;
// invariant(wire): what the job's report names before it only counts; the protocol bounds the list and each entry
export const MAX_PLACES = 40;
// invariant(wire): longest entry of that list
export const MAX_PLACE = 40;
// invariant(math): words whose centres differ by less than this share of a word height share a row
export const ROW_TOLERANCE = 0.6;
// invariant(math): a horizontal gap above this share of a word height starts a new cell
export const CELL_GAP = 1.2;
/** Right-to-left letters (Hebrew and Arabic blocks); Arabic digits run the other way. */
export const RTL_LETTER = /(?=\p{L})[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/gu;
export const ANY_DIGIT = /\p{Nd}/u;
/** Arabic and Persian digits: recognition takes one for another without a doubt. */
export const ARABIC_DIGIT = /[\u0660-\u0669\u06F0-\u06F9]/u;
/** Spaces between two characters of scripts written without them (Chinese, Japanese, Thai). */
export const BETWEEN_SPACELESS =
  /(?<=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\u3000-\u303F\uFF00-\uFF65]) +(?=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\u3000-\u303F\uFF00-\uFF65])/gu;
/** A code or a phone number, not an amount. */
export const LEADING_ZERO = /^-?0\d/u;
// invariant(math): a spreadsheet number keeps this many digits
export const SHEET_DIGITS = 15;
/** Digits and their separators only: a currency or a percent sign would be lost in a number. */
export const NUMBER_CELL = /^[-+(]?\d[\d.,']*\)?$/u;
/** Control characters XML 1.0 cannot hold (tab, line feed and carriage return stay). */
export const XML_FORBIDDEN = /[^\t\n\r\P{Cc}]|\uFFFE|\uFFFF/gu;
/** What is left of a table border, or of its erased edge, when it is read as a word. */
export const RULING_FRAGMENT = /^[|_¦‖[\]=—:]+$/u;
export const TSV_WORD_LEVEL = '5';
export const TSV_COLUMNS = 12;
