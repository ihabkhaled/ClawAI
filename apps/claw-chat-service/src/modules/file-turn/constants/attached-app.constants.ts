/** Words that, right before an attached app's name, say the work is to be done by that app. */
export const APP_CUE_WORDS: ReadonlySet<string> = new Set([
  'with',
  'using',
  'use',
  'via',
  'through',
  'باستخدام',
  'بواسطة',
  'باستعمال',
  'عبر',
  'استخدم',
  'استعمل',
]);

/** Words that may stand between the cue and the name ("with the ImageKit app"). */
export const APP_CUE_FILLERS: ReadonlySet<string> = new Set([
  'the',
  'my',
  'our',
  'app',
  'تطبيق',
  'أداة',
  'اداة',
]);

/** A cue right after one of these says not to use the app. */
export const APP_CUE_NEGATIONS: ReadonlySet<string> = new Set([
  'not',
  "don't",
  'dont',
  'never',
  'لا',
]);

/**
 * Words naming a document container no connected app hands back: such a message is file work even when
 * it names an app. Picture and text formats are left out on purpose, an app can make those.
 */
export const DOCUMENT_CONTAINER_WORDS: readonly string[] = [
  'pdf',
  'docx',
  'word document',
  'word file',
  'xlsx',
  'excel',
  'spreadsheet',
  'pptx',
  'powerpoint',
  'slide deck',
  'presentation',
  'zip',
  'epub',
  'بي دي اف',
  'وورد',
  'اكسل',
  'إكسل',
  'بوربوينت',
  'عرض تقديمي',
];

/** The shortest part of an app's name that is matched on its own. */
// invariant(unit): shorter parts of a name are everyday syllables, not a product.
export const APP_NAME_MIN_LETTERS = 4;

/** Stored files of the user (not links): an app cannot take their bytes. */
export const STORED_SOURCE_PREFIXES: readonly string[] = ['ATT', 'FILE'];
