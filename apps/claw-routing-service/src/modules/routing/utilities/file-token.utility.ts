import type { FileReading, FileToken, FileTokenKind } from '../types/file-lexicon.types';
import type { FileFormatMention } from '../types/file-understanding.types';
import { hasTargetMarker } from './file-text.utility';

/** The nearest token before (-1) or after (1) `index` whose kind is not skipped. */
export function neighbour(
  { tokens }: FileReading,
  index: number,
  step: -1 | 1,
  skipped: ReadonlySet<string> = new Set(),
): FileToken | undefined {
  let at = index + step;
  while (skipped.has(tokens.at(Math.max(at, 0))?.kind ?? '') && at >= 0) at += step;
  return at < 0 ? undefined : tokens.at(at);
}

export function hasKind({ tokens }: FileReading, ...kinds: FileTokenKind[]): boolean {
  return tokens.some((token) => kinds.includes(token.kind));
}

export function wordOf({ text }: FileReading, token: FileToken): string {
  return text.slice(token.start, token.end);
}

/** "as pdf", "pdfに": the format is where the content goes, not the file being talked about. */
export function isMarked(reading: FileReading, mention: FileFormatMention): boolean {
  const at = reading.tokens.findIndex((token) => token.start === mention.start);
  return (
    neighbour(reading, at, -1, new Set(['small', 'file', 'nice']))?.kind === 'into' ||
    neighbour(reading, at, 1, new Set(['file']))?.kind === 'intoAfter' ||
    hasTargetMarker(reading.text, mention)
  );
}

export function nextToFileWord(reading: FileReading, mention: FileFormatMention): boolean {
  const at = reading.tokens.findIndex((token) => token.start === mention.start);
  const quiet = new Set(['small']);
  return ([-1, 1] as const).some((step) => neighbour(reading, at, step, quiet)?.kind === 'file');
}
