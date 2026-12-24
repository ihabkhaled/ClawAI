import {
  FILE_EDIT_ARABIC_WORDS,
  FILE_EDIT_ENGLISH_WORDS,
  FILE_EDIT_FRANCO_SOUNDS,
  FILE_EDIT_UNKNOWN,
} from '../constants/file-edit-lexicon.constants';
import {
  FILE_EDIT_ARABIC_SCRIPT,
  FILE_EDIT_ARTICLE,
  FILE_EDIT_NOUNS,
  FILE_EDIT_NUMBER,
  FILE_EDIT_NUMBER_AND_UNIT,
  FILE_EDIT_PAIRS,
  FILE_EDIT_PHRASE_WORDS,
  FILE_EDIT_PREFIXES,
  FILE_EDIT_RUN,
  FILE_EDIT_SECRET,
  FILE_EDIT_SIZE,
  FILE_EDIT_SIZE_GAPS,
  FILE_EDIT_VERB_PREFIX,
  FILE_EDIT_VERBS,
  FILE_PROGRAM_FILE_WORDS,
} from '../constants/file-edit-words.constants';
import { FILE_UNKNOWN_LANGUAGE } from '../constants/file-text.constants';
import type { FileEditToken, FileEditWord } from '../types/file-edit-words.types';
import { soundOf } from './file-lexicon.utility';
import { findFormatMentions } from './file-text.utility';

/** "ممكن تلفها", "3ayez alefha": the verb as it is written after "can you" and "I want to". */
function askedVerb(text: string): FileEditWord | undefined {
  const stem = text.replace(FILE_EDIT_VERB_PREFIX, '');
  if (stem === text) return undefined;
  const verb =
    FILE_EDIT_ARABIC_WORDS.get(stem) ??
    FILE_EDIT_ARABIC_WORDS.get(`ا${stem}`) ??
    FILE_EDIT_FRANCO_SOUNDS.get(soundOf(stem));
  return verb !== undefined && FILE_EDIT_VERBS.has(verb.kind) ? verb : undefined;
}

function wordNamed(text: string): FileEditWord | undefined {
  const known =
    FILE_EDIT_ARABIC_WORDS.get(text) ??
    FILE_EDIT_ENGLISH_WORDS.get(text) ??
    FILE_EDIT_FRANCO_SOUNDS.get(soundOf(text)) ??
    askedVerb(text);
  if (known !== undefined) return known;
  if (text === '?' || text === '؟') return { kind: 'question', object: false };
  if (text === '-' || text === '–') return { kind: 'to', object: false };
  if (FILE_EDIT_NUMBER.test(text)) return { kind: 'number', object: false, value: Number(text) };
  return FILE_EDIT_SECRET.test(text) ? { kind: 'secret', object: false } : undefined;
}

function plainToken(text: string, word: FileEditWord): FileEditToken {
  return { ...word, text, definite: false };
}

/** "للملف", "عاليمين", "الصفحه": the glued letters are read as the word they stand for. */
function gluedTokens(text: string): FileEditToken[] | null {
  for (const [letters, kind, definite] of FILE_EDIT_PREFIXES) {
    if (!text.startsWith(letters)) continue;
    const rest = text.slice(letters.length);
    const word = wordNamed(rest) ?? formatWord(rest);
    if (word !== undefined && FILE_EDIT_NOUNS.has(word.kind)) {
      return [plainToken(letters, { kind, object: false }), { ...word, text: rest, definite }];
    }
  }
  return null;
}

/** A format by its name: "pdf", "pdfs", "وورد". */
function formatWord(written: string): Omit<FileEditToken, 'text' | 'definite'> | undefined {
  const text = written.replace(/(?<=[a-z]{3})s$/u, '');
  const [mention, ...others] = findFormatMentions(text);
  const isWhole = mention?.start === 0 && mention.end === text.length && others.length === 0;
  return isWhole ? { kind: 'format', object: false, format: mention.format } : undefined;
}

function tokensOf(text: string): FileEditToken[] {
  const [, width, height] = FILE_EDIT_SIZE.exec(text) ?? [];
  if (width !== undefined && height !== undefined) {
    const size = { width: Number(width), height: Number(height) };
    return [{ kind: 'size', object: false, text, definite: false, size }];
  }
  const [, amount, unit] = FILE_EDIT_NUMBER_AND_UNIT.exec(text) ?? [];
  if (amount !== undefined && unit !== undefined) {
    return [amount, unit].map((part) => plainToken(part, wordNamed(part) ?? FILE_EDIT_UNKNOWN));
  }
  const known = wordNamed(text);
  if (known !== undefined) return [plainToken(text, known)];
  const format = formatWord(text);
  return format !== undefined
    ? [{ ...format, text, definite: false }]
    : (gluedTokens(text) ?? [plainToken(text, FILE_EDIT_UNKNOWN)]);
}

/** "صفحتين" is two pages. */
function asPair(token: FileEditToken): FileEditToken[] {
  const kind = FILE_EDIT_PAIRS.get(token.kind);
  return kind === undefined
    ? [token]
    : [
        { ...token, kind: 'number', value: 2 },
        { ...token, kind },
      ];
}

/** A normalised message as the words of a change, the longest phrase first. */
export function readEditTokens(text: string): FileEditToken[] {
  const runs = [
    ...text
      .replaceAll(FILE_EDIT_SIZE_GAPS, (_whole, w: string, h: string) => `${w}x${h}`)
      .matchAll(FILE_EDIT_RUN),
  ].map(([run]) => run);
  const tokens: FileEditToken[] = [];
  let at = 0;
  while (at < runs.length) {
    let taken = 1;
    for (let length = FILE_EDIT_PHRASE_WORDS; length > 1; length -= 1) {
      const phrase = runs.slice(at, at + length).join(' ');
      const word = at + length <= runs.length ? wordNamed(phrase) : undefined;
      if (word === undefined) continue;
      tokens.push(plainToken(phrase, word));
      taken = length;
      break;
    }
    if (taken === 1) tokens.push(...tokensOf(runs.at(at) ?? ''));
    at += taken;
  }
  return tokens.flatMap(asPair);
}

/** "Where is the hosts file": a file of a program, or a question about one, not a file of the user. */
export function isStoredProgramFile(tokens: readonly FileEditToken[]): boolean {
  return tokens.some(
    ({ kind, text }) =>
      kind === 'where' || FILE_PROGRAM_FILE_WORDS.has(text.replace(FILE_EDIT_ARTICLE, '')),
  );
}

/** Arabic when one word of it is, also in Latin letters; formats and numbers say nothing. */
export function languageOfEdit(tokens: readonly FileEditToken[]): string {
  if (tokens.some(({ text }) => FILE_EDIT_ARABIC_SCRIPT.test(text))) return 'ar';
  const words = tokens.filter(({ kind }) => !['format', 'number', 'size'].includes(kind));
  if (
    words.some(
      ({ text }) =>
        !FILE_EDIT_ENGLISH_WORDS.has(text) && FILE_EDIT_FRANCO_SOUNDS.has(soundOf(text)),
    )
  )
    return 'ar';
  return words.some(({ text }) => FILE_EDIT_ENGLISH_WORDS.has(text)) ? 'en' : FILE_UNKNOWN_LANGUAGE;
}
