import type { FileAction, FileFormat, FileIntent } from '@claw/shared-types';

/** What a word says in a request that changes a file, sends it, or asks for a stored one. */
export type FileEditWordClass =
  // Verbs. `send` hands over, `make` and `put` need something else to say what.
  | 'get'
  | 'keep'
  | 'remove'
  | 'cut'
  | 'rotate'
  | 'turn'
  | 'merge'
  | 'lock'
  | 'close'
  | 'resize'
  | 'shrink'
  | 'make'
  | 'put'
  | 'send'
  // What is changed.
  | 'sound'
  | 'image'
  | 'video'
  | 'page'
  | 'pages2'
  | 'second'
  | 'seconds2'
  | 'minute'
  | 'minutes2'
  | 'file'
  | 'password'
  | 'email'
  | 'width'
  | 'height'
  // How much and where to.
  | 'only'
  | 'first'
  | 'from'
  | 'to'
  | 'into'
  | 'on'
  | 'right'
  | 'left'
  | 'degrees'
  | 'pixels'
  | 'together'
  // "it", "this", "my", "me", "please", "can you", "where is".
  | 'it'
  | 'this'
  | 'my'
  | 'me'
  | 'small'
  | 'modal'
  | 'where';

export type FileEditTokenKind =
  FileEditWordClass | 'number' | 'size' | 'secret' | 'format' | 'question' | 'unknown';

/** Endings that say "it" or "them" ("لفها", "edmeghom"), and endings that do not ("ابعتلي"). */
export interface FileEditEndings {
  object: string;
  plain: string;
}

/** One way of writing. A trailing `~` adds each of `endings`; a `!` says the word has its object. */
export interface FileEditVocabulary extends Partial<Record<FileEditWordClass, string>> {
  endings?: FileEditEndings;
  numbers?: string;
}

export interface FileEditWord {
  kind: FileEditTokenKind;
  /** The verb already says what it is done to. */
  object: boolean;
  value?: number;
}

export interface FileEditToken extends FileEditWord {
  text: string;
  /** Written with "the" on it: "الصفحة". */
  definite: boolean;
  format?: FileFormat;
  size?: { width: number; height: number };
}

/** What the words ask for, before anybody looked at the files. */
export type FileEditRequest =
  | { kind: 'SOUND' }
  | { kind: 'OPS'; ops: FileIntent['ops'] }
  | { kind: 'MERGE'; format: FileFormat | null }
  | { kind: 'LOCK'; named: boolean; ops: FileIntent['ops'] }
  | { kind: 'EMAIL'; mine: boolean; format: FileFormat | null; media: 'image' | 'video' | null }
  | { kind: 'FIND'; name: string }
  | { kind: 'DELETE'; name: string };

export type FileEditTokens = readonly FileEditToken[];

export type FileEditEmail = Extract<FileEditRequest, { kind: 'EMAIL' }>;
export type FileEditLock = Extract<FileEditRequest, { kind: 'LOCK' }>;

/** What a reading of words settles; everything else of the intent is empty. */
export type FileEditPart = Pick<FileIntent, 'sources'> & {
  action: FileAction;
} & Partial<FileIntent>;
