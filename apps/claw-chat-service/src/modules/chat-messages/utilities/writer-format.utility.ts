import { DEFAULT_FILE_FORMAT, FILE_FORMAT_KEYWORDS } from '../constants/file-writer.constants';
import {
  BINARY_FILE_FORMATS,
  DOTTED_TARGET_LEAD,
  FILE_NAME_STEM,
  FORMAT_TOKEN_PATTERN,
  LINK_FORMAT_ALIASES,
  LINK_IN_TEXT_PATTERN,
  TARGETED_FORMAT_PATTERN,
  WRITER_REFUSAL_REASON_MAX_CHARS,
  WRITER_REFUSAL_SENTINEL,
  WRITER_TARGET_TAIL_WORDS,
} from '../constants/link-file.constants';
import type { WriterFormatDecision } from '../types/link-file-turn.types';
import { detectRequestedFileFormat } from './file-format.utility';
import { isTypeMention, wordsBesides } from './link-file-planner.utility';

const WRITER_FORMATS: ReadonlySet<string> = new Set([
  ...FILE_FORMAT_KEYWORDS.map(([format]) => format),
  DEFAULT_FILE_FORMAT,
]);

/**
 * The file type the writer makes (ADR-315). A binary type it cannot make is refused; a text type
 * without its own renderer goes to .txt and the reply says so; so does a request that names none.
 */
export function decideWriterFormat(input: {
  /** A format already checked to be writable (manual pick or routed intent). */
  chosen: string | undefined;
  /** The extension a MODEL intent named, supported or not. */
  named: string | undefined;
  prompt: string;
  /** Words besides a binary type before it reads as a subject to write about. */
  targetMaxWords: number;
}): WriterFormatDecision {
  if (input.chosen !== undefined) {
    return { refused: false, format: input.chosen };
  }
  const named = input.named?.replace(/^\./u, '').toLowerCase();
  if (named !== undefined && named !== '') {
    return decideNamed(named);
  }
  const text = input.prompt.replaceAll(LINK_IN_TEXT_PATTERN, ' ').replaceAll(/\s+/gu, ' ').trim();
  const target = binaryTarget(text, input.targetMaxWords);
  if (target !== null) {
    return { refused: true, named: target };
  }
  const mentioned = FILE_FORMAT_KEYWORDS.some(
    ([, pattern]) => input.prompt.match(pattern) !== null,
  );
  if (mentioned) {
    return { refused: false, format: detectRequestedFileFormat(input.prompt) };
  }
  for (const match of text.matchAll(TARGETED_FORMAT_PATTERN)) {
    if ((match[1] ?? '').toLowerCase() === 'txt') {
      return { refused: false, format: DEFAULT_FILE_FORMAT };
    }
  }
  return { refused: false, format: DEFAULT_FILE_FORMAT, note: 'DEFAULT_AS_TEXT' };
}

/**
 * The binary type a message asks FOR, when nothing but the words name it. It must be the only type
 * named, not a `*.ext` pattern, and close a short request: otherwise it is part of the subject, and
 * the writer (which may still refuse) takes the turn.
 */
function binaryTarget(text: string, maxWords: number): string | null {
  const types = namedTypes(text);
  const [only] = types;
  if (only === undefined || types.size > 1 || !BINARY_FILE_FORMATS.has(only)) {
    return null;
  }
  if (text.includes(`*.${only}`) || wordsBesides(text, only) > maxWords) {
    return null;
  }
  const asked = [...text.matchAll(TARGETED_FORMAT_PATTERN)].some(
    (match) =>
      (match[1] ?? '').toLowerCase() === only &&
      isTypeMention(match, text) &&
      closesTheRequest(match, text),
  );
  return asked ? only : null;
}

function closesTheRequest(match: RegExpMatchArray, text: string): boolean {
  const start = match.index ?? 0;
  const dotOnly = match[0].startsWith('.');
  return (
    (!dotOnly || DOTTED_TARGET_LEAD.test(text.slice(0, start))) &&
    wordsBesides(text.slice(start + match[0].length), null) <= WRITER_TARGET_TAIL_WORDS
  );
}

/** The distinct file types a message names; a file name's own extension is not one. */
function namedTypes(text: string): ReadonlySet<string> {
  const types = [...text.matchAll(FORMAT_TOKEN_PATTERN)]
    .filter((match) => {
      const token = (match[1] ?? '').toLowerCase();
      const start = match.index ?? 0;
      return (
        (BINARY_FILE_FORMATS.has(token) || LINK_FORMAT_ALIASES.has(token)) &&
        token !== 'text' &&
        token !== 'word' &&
        (isTypeMention(match, text) || text.charAt(start - 1) === '.') &&
        !FILE_NAME_STEM.test(text.slice(Math.max(0, start - 2), start))
      );
    })
    .map((match) => (match[1] ?? '').toLowerCase());
  return new Set(types);
}

function decideNamed(named: string): WriterFormatDecision {
  const alias = LINK_FORMAT_ALIASES.get(named)?.toUpperCase();
  const unwritable: WriterFormatDecision = BINARY_FILE_FORMATS.has(named)
    ? { refused: true, named }
    : { refused: false, format: DEFAULT_FILE_FORMAT, note: 'NAMED_AS_TEXT', named };
  return alias !== undefined && WRITER_FORMATS.has(alias)
    ? { refused: false, format: alias }
    : unwritable;
}

/** The writer's own "I cannot produce this", with its reason; null for real content. */
export function writerRefusalReason(content: string): string | null {
  const trimmed = content.trim();
  return !trimmed.startsWith(WRITER_REFUSAL_SENTINEL)
    ? null
    : trimmed
        .slice(WRITER_REFUSAL_SENTINEL.length)
        .replace(/^\s*[:：-]\s*/u, '')
        .trim()
        .slice(0, WRITER_REFUSAL_REASON_MAX_CHARS);
}
