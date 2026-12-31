import { QUESTION_FENCE_LANGUAGE } from '../constants/question-set.constants';
import type { FenceScanState, QuestionFence } from '../types/question-set.types';

/** The run of ``` or ~~~ that opens or closes a fence, or ''. Four spaces make an indented code line. */
function fenceMarker(line: string): string {
  const trimmed = line.trimStart();
  const first = trimmed.charAt(0);
  if (line.length - trimmed.length > 3 || (first !== '`' && first !== '~')) return '';
  let length = 0;
  while (trimmed.charAt(length) === first) length += 1;
  return length >= 3 ? trimmed.slice(0, length) : '';
}

function closes(line: string, open: string): boolean {
  const marker = fenceMarker(line);
  return (
    marker.charAt(0) === open.charAt(0) &&
    marker.length >= open.length &&
    line.trim().length === marker.length
  );
}

function scanLine(state: FenceScanState, line: string, index: number): void {
  if (state.open !== null) {
    if (!closes(line, state.open.marker)) return;
    if (state.open.isQuestions) state.found = { start: state.open.line, end: index };
    state.open = null;
    return;
  }
  const marker = fenceMarker(line);
  if (marker === '') return;
  const language = line.trimStart().slice(marker.length).trim();
  state.open = {
    marker,
    isQuestions: marker.startsWith('`') && language === QUESTION_FENCE_LANGUAGE,
    line: index,
  };
}

/**
 * The last top-level question block of an answer, with the text around it. One pass over the lines, no
 * backtracking pattern. A block inside another fence is an example, not a question. An unclosed block at the
 * end counts: a cut reply then fails the JSON read and stays as written.
 */
export function splitQuestionFence(content: string): QuestionFence | null {
  if (!content.includes(QUESTION_FENCE_LANGUAGE)) return null;
  const lines = content.split('\n');
  const state: FenceScanState = { open: null, found: null };
  for (const [index, line] of lines.entries()) scanLine(state, line, index);
  const unclosed = state.open?.isQuestions === true ? state.open.line : null;
  const start = unclosed ?? state.found?.start;
  if (start === undefined) return null;
  const end = unclosed === null ? (state.found?.end ?? lines.length) : lines.length;
  return {
    before: lines.slice(0, start).join('\n').trim(),
    body: lines.slice(start + 1, end).join('\n'),
    after: lines
      .slice(end + 1)
      .join('\n')
      .trim(),
  };
}
