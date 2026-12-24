import type { FileEditWord } from '../types/file-edit-words.types';
import { compileEditSounds, compileEditWords } from '../utilities/file-edit-compile.utility';
import { FILE_EDIT_ARABIC, FILE_EDIT_ENGLISH, FILE_EDIT_FRANCO } from './file-edit-words.constants';

/** The word lists of short file changes, ready to look a word up in. */
export const FILE_EDIT_ARABIC_WORDS: ReadonlyMap<string, FileEditWord> =
  compileEditWords(FILE_EDIT_ARABIC);
export const FILE_EDIT_ENGLISH_WORDS: ReadonlyMap<string, FileEditWord> =
  compileEditWords(FILE_EDIT_ENGLISH);
/** Franco-Arabic has no fixed spelling. */
export const FILE_EDIT_FRANCO_SOUNDS: ReadonlyMap<string, FileEditWord> =
  compileEditSounds(FILE_EDIT_FRANCO);
export const FILE_EDIT_UNKNOWN: FileEditWord = { kind: 'unknown', object: false };
