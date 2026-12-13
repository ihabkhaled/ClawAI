import {
  TRANSCRIBE_CHUNK_CONTEXT_FORMAT_CHARACTERS,
  TRANSCRIBE_CHUNK_CONTEXT_MAX_CHARS,
  TRANSCRIBE_CHUNK_CONTEXT_SPACED_CHARACTERS,
  TRANSCRIBE_CHUNK_CONTEXT_WHITESPACE_RUN,
  TRANSCRIBE_CHUNK_HINTS_PREAMBLE,
  TRANSCRIBE_CHUNK_HINTS_RULES,
  TRANSCRIBE_CHUNK_INSTRUCTION,
  TRANSCRIBE_CHUNK_ISO_639_1_PATTERN,
} from '../constants/transcribe-chunk.constants';

/**
 * The background text a caller sent, made safe to show a model as data: control and format
 * characters and angle brackets removed (the tags around it cannot be forged), whitespace folded to
 * single spaces, cut to `TRANSCRIBE_CHUNK_CONTEXT_MAX_CHARS` characters. `undefined` when nothing is
 * left. Never logged.
 */
export function cleanChunkContext(raw: string | undefined): string | undefined {
  if (raw === undefined) {
    return undefined;
  }
  const folded = raw
    .replaceAll(TRANSCRIBE_CHUNK_CONTEXT_FORMAT_CHARACTERS, '')
    .replaceAll(TRANSCRIBE_CHUNK_CONTEXT_SPACED_CHARACTERS, ' ')
    .replaceAll(TRANSCRIBE_CHUNK_CONTEXT_WHITESPACE_RUN, ' ')
    .trim();
  // Code points, so a cut never splits a surrogate pair.
  const cut = [...folded].slice(0, TRANSCRIBE_CHUNK_CONTEXT_MAX_CHARS).join('').trim();
  return cut.length > 0 ? cut : undefined;
}

/**
 * The hint as OpenAI's `language` parameter takes it: its primary subtag when that is a two-letter
 * ISO 639-1 code (`pt-BR` -> `pt`), else `undefined` (a three-letter or unknown code is not sent).
 */
export function isoLanguageOf(hint: string | undefined): string | undefined {
  const primary = hint?.split('-')[0]?.toLowerCase();
  return primary !== undefined && TRANSCRIBE_CHUNK_ISO_639_1_PATTERN.test(primary)
    ? primary
    : undefined;
}

/**
 * The Gemini instruction of a chunk. With neither hint it is `TRANSCRIBE_CHUNK_INSTRUCTION` exactly
 * (an older caller is unchanged); with one, the language and the background text follow it as data.
 */
export function buildChunkInstruction(hints: {
  languageHint?: string | undefined;
  context?: string | undefined;
}): string {
  const { languageHint, context } = hints;
  if (languageHint === undefined && context === undefined) {
    return TRANSCRIBE_CHUNK_INSTRUCTION;
  }
  return [
    TRANSCRIBE_CHUNK_INSTRUCTION,
    TRANSCRIBE_CHUNK_HINTS_PREAMBLE,
    ...(languageHint === undefined ? [] : [`<language_hint>${languageHint}</language_hint>`]),
    ...(context === undefined ? [] : [`<background>${context}</background>`]),
    TRANSCRIBE_CHUNK_HINTS_RULES,
  ].join(' ');
}
