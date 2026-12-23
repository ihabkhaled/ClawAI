import { FileFormat, FileInputFamily } from '@claw/shared-types';
import type { FileTokenKind } from '../types/file-lexicon.types';

const classes = (...kinds: FileTokenKind[]): ReadonlySet<string> => new Set<string>(kinds);

export const FILE_VERB_KINDS = ['make', 'want', 'give', 'change'] as const;
export const FILE_VERB_CLASSES = classes(...FILE_VERB_KINDS);
export const FILE_ORDER_KINDS = ['make', 'give', 'change'] as const;
/** Words that say nothing about the job. */
export const FILE_QUIET_CLASSES = classes('small', 'modal', 'self', 'nice');
export const FILE_SMALL_AND_POINTER_CLASSES = classes('small', 'pointer');
/** What new content may be about. */
export const FILE_SUBJECT_CLASSES = classes('unknown', 'code', 'work', 'format', 'media');
export const FILE_BEFORE_SUBJECT_CLASSES = classes('about', 'contents');
/** "the", "my", "this": the next word is already there. */
export const FILE_EXISTING_CLASSES = classes('definite', 'possessive', 'pointer');
export const FILE_DESCRIBING_CLASSES = classes('unknown', 'nice', 'shape');
export const FILE_SMALL_CLASSES = classes('small', 'file', 'nice', 'definite');
/** Something that is already there. */
export const FILE_THING_CLASSES = classes('pointer', 'answer', 'media', 'file', 'work');
/** "about this", "of my answer": what may stand between the two words. */
export const FILE_BETWEEN_CLASSES = classes('small', 'definite', 'possessive', 'nice');
/** "a pdf brochure for": what may stand between a format and the word for "with". */
export const FILE_NAMED_FILE_CLASSES = classes('small', 'nice', 'shape', 'file', 'work');
/** "comparing pdf and epub": between the word for "about" and one of the formats. */
export const FILE_LISTED_FORMAT_CLASSES = classes('small', 'definite', 'format');
/** What may still follow the file a message ends on: "… als ZIP bitte", "ZIP में दो". */
export const FILE_CLOSING_CLASSES = classes('small', 'intoAfter', 'file', 'break', 'give', 'want');
/** "in my new pdf": between the word for "in" and the file that is already there. */
export const FILE_BEFORE_CONTAINER_CLASSES = classes(
  'small',
  'definite',
  'possessive',
  'pointer',
  'nice',
);
/** "a resignation letter as a pdf": what may stand between a document and its format. */
export const FILE_BETWEEN_WORK_CLASSES = classes('small', 'nice', 'shape', 'unknown', 'file');
/** What may stand between a format and the word that governs it: "a nice new pdf file". */
export const FILE_AROUND_FORMAT_CLASSES = classes(
  'small',
  'nice',
  'shape',
  'file',
  'into',
  'intoAfter',
);

/** "Smaller for WhatsApp": what the file is for changes nothing about it. */
export const FILE_PURPOSE_WORDS: ReadonlySet<string> = new Set([
  'for',
  'عشان',
  'علشان',
  '3ashan',
  '3shan',
  '3alashan',
  'para',
  'pour',
  'per',
  'fur',
  'voor',
  'для',
  'dla',
  'pro',
  'για',
  'icin',
  'براي',
  'के लिए',
  'untuk',
  'cho',
]);

/** "how" and "as" in one word: before a verb it asks how something is done. */
export const FILE_HOW_WORDS: ReadonlySet<string> = new Set(['como', 'come', 'как', 'comme']);

/**
 * Formats people also get as text in the chat ("give me the html"): only the word "file", or a verb
 * such as "save", asks for a download.
 */
export const FILE_INLINE_FORMATS: ReadonlySet<FileFormat> = new Set([
  FileFormat.HTML,
  FileFormat.MD,
  FileFormat.JSON,
  FileFormat.XML,
  FileFormat.YAML,
  FileFormat.TOML,
  FileFormat.SQL,
  FileFormat.SVG,
  FileFormat.TEX,
  FileFormat.IPYNB,
]);
/** Never started from words alone: what goes inside is a guess. */
export const FILE_NEVER_NEW_FORMATS: ReadonlySet<FileFormat> = new Set([FileFormat.ZIP]);

/** Files whose words can be laid out as another document when no engine converts them. */
export const FILE_READABLE_FAMILIES: ReadonlySet<FileInputFamily> = new Set([
  FileInputFamily.TEXT,
  FileInputFamily.DOCUMENT,
  FileInputFamily.SPREADSHEET,
  FileInputFamily.PRESENTATION,
  FileInputFamily.PDF,
  FileInputFamily.DATA,
]);

// invariant(security): the most characters of one message the keyword guard reads word by word
export const FILE_GUARD_MAX_CHARS = 400;
// invariant(unit): shorter endings are parts of ordinary words
export const FILE_GLUED_ENDING_MIN_CHARS = 4;

/** Franco-Arabic spellings of one sound. */
export const FILE_SPOKEN_LETTERS: readonly (readonly [letters: string, spoken: string])[] = [
  ['5', 'kh'],
  ['8', 'gh'],
  ['ou', 'o'],
  ['u', 'o'],
  ['ei', 'i'],
  ['e', 'i'],
  ['y', 'i'],
];

/** Where one part of a message ends; a dot counts only before a space or at the end. */
export const FILE_BREAKS = /[,;:!?،؛؟、，；：。！？]|\.(?=\s|$)/gu;
export const FILE_QUESTION_MARK = /[?؟？]/u;
export const FILE_WORD_RUN = /[\p{L}\p{N}][\p{L}\p{M}\p{N}_]*/gu;
