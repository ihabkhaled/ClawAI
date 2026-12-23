import {
  FILE_BREAKS,
  FILE_GLUED_ENDING_MIN_CHARS,
  FILE_SPOKEN_LETTERS,
  FILE_WORD_RUN,
} from '../constants/file-request.constants';
import type { FileFormatMention } from '../types/file-understanding.types';
import type {
  FileLexicon,
  FileLexiconSource,
  FileReading,
  FileToken,
  FileWordClass,
} from '../types/file-lexicon.types';
import { normalizeFileText } from './file-normalize.utility';
import { findTerm } from './file-text.utility';

function listOf(words: string | undefined): string[] {
  return (words ?? '')
    .split(',')
    .map((word) => word.trim())
    .filter((word) => word.length > 0);
}

/** Franco-Arabic as it is said: "khaleeha" and "5aliha", "nos5a" and "noskha", "bass" and "bas". */
export function soundOf(word: string): string {
  let sound = word;
  for (const [letters, spoken] of FILE_SPOKEN_LETTERS) sound = sound.replaceAll(letters, spoken);
  return [...sound].filter((letter, index, all) => letter !== all[index - 1]).join('');
}

/** One flat list per language, longest first. A word listed twice keeps its first class. */
export function compileLexicon(
  language: string,
  source: FileLexiconSource,
  shared: FileLexiconSource,
): FileLexicon {
  const endings = ['', ...listOf(source.endings)];
  const words = new Map<string, FileWordClass>();
  for (const part of [source, shared]) {
    const {
      endings: _endings,
      nounLast: _nounLast,
      formatLast: _formatLast,
      nounFirst: _nounFirst,
      freeSpelling: _freeSpelling,
      vocative: _vocative,
      gluedContents: _glued,
      ...lists
    } = part;
    for (const [wordClass, list] of Object.entries(lists)) {
      for (const word of listOf(list)) {
        const forms = word.endsWith('~') ? endings.map((end) => word.slice(0, -1) + end) : [word];
        for (const form of forms.map(normalizeFileText)) {
          if (!words.has(form)) words.set(form, wordClass as FileWordClass);
        }
      }
    }
  }
  return {
    language,
    shared: new Set(Object.values(shared).flatMap((list) => listOf(String(list)))),
    order: {
      nounLast: source.nounLast === true,
      formatLast: source.formatLast === true,
      nounFirst: source.nounFirst === true,
    },
    gluedContents: listOf(source.gluedContents),
    vocative: source.vocative ?? null,
    sounds:
      source.freeSpelling === true
        ? new Map([...words].reverse().map(([word, wordClass]) => [soundOf(word), wordClass]))
        : null,
    words: [...words].sort((left, right) => right[0].length - left[0].length),
  };
}

/** "اكسل بمصاريف البيت": the letter right after a file or a format is a word of its own. */
function splitGlued(
  tokens: readonly FileToken[],
  text: string,
  letters: readonly string[],
): FileToken[] {
  return tokens.flatMap((token, index) => {
    const before = tokens[index - 1]?.kind;
    const named = before === 'format' || before === 'file' || before === 'work';
    const letter = letters.find((candidate) => text.startsWith(candidate, token.start));
    const start = token.start + (letter?.length ?? 0);
    return token.kind === 'unknown' && named && letter !== undefined && start < token.end
      ? [
          { kind: 'contents', start: token.start, end: start },
          { kind: 'unknown', start, end: token.end },
        ]
      : [token];
  });
}

/** "وورد يا برنس": the word after "يا" is a person, whatever it is. */
function nameThePerson(
  tokens: readonly FileToken[],
  text: string,
  vocative: string | null,
): FileToken[] {
  return tokens.map((token, index) => {
    const before = tokens[index - 1];
    return token.kind === 'unknown' &&
      before !== undefined &&
      text.slice(before.start, before.end) === vocative
      ? { ...token, kind: 'small' }
      : token;
  });
}

/** "घराबद्दल", "పిల్లలకోసం": the word for "about" written onto the subject it follows. */
function splitEndings(
  tokens: readonly FileToken[],
  text: string,
  lexicon: FileLexicon,
): FileToken[] {
  const endings = lexicon.words.filter(
    ([term, wordClass]) => wordClass === 'aboutAfter' && term.length >= FILE_GLUED_ENDING_MIN_CHARS,
  );
  return tokens.flatMap((token) => {
    if (token.kind !== 'unknown') return [token];
    const word = text.slice(token.start, token.end);
    const ending = endings.find(([term]) => word.length > term.length && word.endsWith(term));
    const cut = token.end - (ending?.[0].length ?? 0);
    return ending === undefined
      ? [token]
      : [
          { kind: 'unknown', start: token.start, end: cut },
          { kind: 'aboutAfter', start: cut, end: token.end },
        ];
  });
}

/**
 * A normalised message as words of one language. Found words are blanked, longest first, so an
 * article glued to one ("الصورة") is read next, and what is left at the end is unknown.
 */
export function readTokens(
  text: string,
  mentions: readonly FileFormatMention[],
  lexicon: FileLexicon,
): FileReading {
  const tokens: FileToken[] = [];
  let rest = text;
  const take = (kind: FileToken['kind'], start: number, end: number): void => {
    tokens.push({ kind, start, end });
    rest = rest.slice(0, start) + ' '.repeat(end - start) + rest.slice(end);
  };
  // "json schema" is code, not a JSON file.
  const names = mentions.filter((mention) => {
    const code = lexicon.words.find(
      ([term, wordClass]) =>
        wordClass === 'code' &&
        term.length > mention.end - mention.start &&
        findTerm(text, term).some((at) => at <= mention.start && at + term.length >= mention.end),
    );
    return code === undefined;
  });
  for (const { start, end } of names) take('format', start, end);
  for (const [term, wordClass] of lexicon.words) {
    if (!rest.includes(term)) continue;
    for (const start of findTerm(rest, term)) take(wordClass, start, start + term.length);
  }
  for (const found of text.matchAll(FILE_BREAKS)) {
    tokens.push({ kind: 'break', start: found.index, end: found.index + found[0].length });
  }
  for (const found of rest.matchAll(FILE_WORD_RUN)) {
    const kind = lexicon.sounds?.get(soundOf(found[0])) ?? 'unknown';
    tokens.push({ kind, start: found.index, end: found.index + found[0].length });
  }
  return {
    text,
    mentions: names,
    tokens: splitGlued(
      splitEndings(
        nameThePerson(
          [...tokens].sort((left, right) => left.start - right.start),
          text,
          lexicon.vocative,
        ),
        text,
        lexicon,
      ),
      text,
      lexicon.gluedContents,
    ),
    order: lexicon.order,
  };
}
