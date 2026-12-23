import type { FileFormat } from '@claw/shared-types';
import type { FileFormatMention } from './file-understanding.types';

/** What a word does in a short file request. */
export type FileWordClass =
  // Verbs: produce something, ask for it, hand it over, change its form, "can you".
  | 'make'
  | 'want'
  | 'give'
  | 'change'
  | 'modal'
  // What it is about: "it", "my", "the", "file", "photo", "your answer", "report".
  | 'pointer'
  | 'possessive'
  | 'definite'
  | 'file'
  | 'media'
  | 'answer'
  | 'work'
  // What stands next to a format or a subject: "as", "about", "with".
  | 'into'
  | 'intoAfter'
  | 'about'
  | 'aboutAfter'
  | 'contents'
  // "please", "I", "nice", "short", "a bit".
  | 'small'
  | 'self'
  | 'nice'
  | 'shape'
  | 'amount'
  // "smaller"; "script", "python".
  | 'smaller'
  | 'code';

/**
 * The words of one language, one comma-separated list per class. A word stands in one class only: the
 * first class listed wins. A trailing `~` adds each of `endings` ("حول~" also reads "حولها").
 */
export interface FileLexiconSource extends Partial<Record<FileWordClass, string>> {
  endings?: string;
  /** The subject stands before the noun it describes: "关于猫的pdf". */
  nounLast?: boolean;
  /** What describes a file stands before it: "家計簿のエクセル", "gider excel". */
  formatLast?: boolean;
  /** What describes a document stands after it: "таблица excel расходов". */
  nounFirst?: boolean;
  /** Vowels and doubled letters are typed as they sound: "khaliha", "khaleeha". */
  freeSpelling?: boolean;
  /** The word before a name or a nickname: "يا برنس". Who is spoken to says nothing about the job. */
  vocative?: string;
  /** "With" and "for" glued to the next word: "اكسل بمصاريف البيت", "ملف اكسل للجيم". */
  gluedContents?: string;
}

/** How a language orders the words of a request. */
export interface FileWordOrder {
  nounLast: boolean;
  formatLast: boolean;
  nounFirst: boolean;
}

export interface FileLexicon {
  /** BCP-47. */
  language: string;
  /** The words typed inside every language: they say nothing about which one it is. */
  shared: ReadonlySet<string>;
  order: FileWordOrder;
  gluedContents: readonly string[];
  vocative: string | null;
  /** The words again as they sound, for a language typed without fixed spelling. */
  sounds: ReadonlyMap<string, FileWordClass> | null;
  /** Normalised, longest first, so "thank you" wins over "you". */
  words: readonly (readonly [term: string, wordClass: FileWordClass])[];
}

export type FileTokenKind = FileWordClass | 'format' | 'unknown' | 'break';

/** One word of a message, in reading order. `unknown` is a run of text no list knows. */
export interface FileToken {
  kind: FileTokenKind;
  start: number;
  end: number;
}

/** A message read with the words of one language. */
export interface FileReading {
  text: string;
  tokens: readonly FileToken[];
  /** The format names that are not part of a code term. */
  mentions: readonly FileFormatMention[];
  order: FileWordOrder;
}

/** A message that says nothing but "this, as that format" or "smaller". */
export interface FileBareRequest {
  /** Null for "smaller". */
  format: FileFormat | null;
  /** "Save it", "as a file": a download, not another way to show an answer. */
  download: boolean;
  /** "word" with nothing next to it. */
  loose: boolean;
  /** "the photo", "my cv": only a file can be meant. */
  needsFile: boolean;
  /** "make a logo as png": a new picture, unless a file came with the message. */
  maybeNew: boolean;
  /** "your answer", "about this": only the last answer can be meant. */
  needsAnswer: boolean;
}
