import {
  ACTION_REQUEST_PATTERNS,
  CODE_LINE_ALONE,
  CODE_LINE_END,
  CODE_LINE_SHARE,
  CODE_LINE_START,
  CODE_MIN_LINES,
  STACK_FRAME_LINE,
  TRANSCRIPT_LINE,
  TRANSCRIPT_MIN_LINES,
  WORD_JOINERS,
} from '../constants/incident-sanitizer.constants';

/** One spelling for full-width letters, letter case, line breaks and `snake_case` or `kebab-case` words. */
function foldForMatching(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(WORD_JOINERS, ' ');
}

/** True when the text talks to whoever reads it, an agent above all, instead of describing a failure. */
export function asksForAction(text: string): boolean {
  const folded = foldForMatching(text);
  return ACTION_REQUEST_PATTERNS.some((pattern) => pattern.test(folded));
}

function looksLikeCode(line: string): boolean {
  return (
    !STACK_FRAME_LINE.test(line) &&
    (CODE_LINE_START.test(line) || CODE_LINE_END.test(line) || CODE_LINE_ALONE.test(line))
  );
}

/** The line count of a block of source code or a chat transcript, or 0 for ordinary error text. */
export function countForeignLines(text: string): number {
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const speakers = lines.filter((line) => TRANSCRIPT_LINE.test(line));
  if (speakers.length >= TRANSCRIPT_MIN_LINES) return lines.length;
  if (lines.length < CODE_MIN_LINES) return 0;
  const code = lines.filter(looksLikeCode);
  return code.length / lines.length >= CODE_LINE_SHARE ? lines.length : 0;
}
