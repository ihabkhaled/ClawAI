import {
  STT_CONTEXT_CONTROL_PATTERN,
  STT_DIGIT_PATTERN,
  STT_EXPECTED_SCRIPT_BY_LANGUAGE,
  STT_LATIN_LETTER_PATTERN,
  STT_LATIN_TOKEN_PATTERN,
  STT_MISMATCH_MIN_LETTERS,
  STT_MISMATCH_MIN_SCRIPT_SHARE,
  STT_NON_LATIN_LETTER_PATTERN,
  STT_NUMBER_WORDS,
  STT_RECHECK_FORBIDDEN_PATTERN,
  STT_RECHECK_MAX_ALIGN_TOKENS,
  STT_RECHECK_MAX_CHANGED_SHARE,
  STT_RECHECK_MAX_HUNK_TOKENS,
  STT_RECHECK_MAX_LENGTH_RATIO,
  STT_RECHECK_MIN_LENGTH_RATIO,
  STT_RECHECK_MISMATCH_MAX_LENGTH_RATIO,
  STT_RECHECK_MISMATCH_MIN_LENGTH_RATIO,
  STT_RECHECK_NEIGHBOUR_TOKENS,
  STT_REPEAT_DISTINCT_RATIO,
  STT_REPEAT_MIN_TOKENS,
  STT_REPEAT_RUN_LENGTH,
  STT_RISK_WEIGHT_LANGUAGE_MISMATCH,
  STT_RISK_WEIGHT_LATIN_IN_NON_LATIN,
  STT_RISK_WEIGHT_NUMBERS,
  STT_RISK_WEIGHT_REPETITIVE,
  STT_RISK_WEIGHT_SHORT,
  STT_RISK_WEIGHT_UNCLEAR,
  STT_SHORT_MAX_TOKENS,
  STT_SHORT_MIN_BYTES,
  STT_TOKEN_EDGE_PUNCTUATION,
  STT_UNCLEAR_MARKER,
} from '../constants/stt-accuracy.constants';
import {
  type SttHunk,
  type SttRecheckVerdict,
  type SttRiskAssessment,
} from '../types/stt-accuracy.types';
import { isModelAudioRefusal } from './transcription-error.utility';

const NUMBER_WORD_SET: ReadonlySet<string> = new Set(STT_NUMBER_WORDS);

export function tokensOf(text: string): string[] {
  return text.split(/\s+/u).filter((token) => token.length > 0);
}

function coreOf(token: string): string {
  return token.replaceAll(STT_TOKEN_EDGE_PUNCTUATION, '');
}

function countMatches(text: string, pattern: RegExp): number {
  return text.match(pattern)?.length ?? 0;
}

/** True when the letters are mostly NOT Latin: only then can a Latin name "flip script". */
export function isNonLatinDominant(text: string): boolean {
  const nonLatin = countMatches(text, STT_NON_LATIN_LETTER_PATTERN);
  return nonLatin > 0 && nonLatin >= countMatches(text, STT_LATIN_LETTER_PATTERN);
}

function isNumberToken(token: string): boolean {
  const core = coreOf(token);
  return STT_DIGIT_PATTERN.test(core) || NUMBER_WORD_SET.has(core.toLowerCase());
}

function isUnclearToken(token: string): boolean {
  return token.toLowerCase().includes(STT_UNCLEAR_MARKER);
}

function isRiskyToken(token: string, nonLatinDominant: boolean): boolean {
  return (
    isUnclearToken(token) ||
    isNumberToken(token) ||
    (nonLatinDominant && STT_LATIN_TOKEN_PATTERN.test(coreOf(token)))
  );
}

/** The positions of the tokens a second listening should look at, in the first transcript. */
export function riskyTokenIndexes(tokens: readonly string[], nonLatinDominant: boolean): number[] {
  const found: number[] = [];
  for (const [index, token] of tokens.entries()) {
    if (isRiskyToken(token, nonLatinDominant)) {
      found.push(index);
    }
  }
  return found;
}

function hasRepeatRun(tokens: readonly string[]): boolean {
  let run = 1;
  for (let index = 1; index < tokens.length; index += 1) {
    run = tokens.at(index) === tokens.at(index - 1) ? run + 1 : 1;
    if (run >= STT_REPEAT_RUN_LENGTH) {
      return true;
    }
  }
  return false;
}

function isRepetitive(tokens: readonly string[]): boolean {
  return hasRepeatRun(tokens)
    ? true
    : tokens.length >= STT_REPEAT_MIN_TOKENS &&
        new Set(tokens).size / tokens.length < STT_REPEAT_DISTINCT_RATIO;
}

/** The hinted language's expected script covers too little of the text's letters. */
function isScriptMismatch(text: string, hintedPrimary: string | undefined): boolean {
  const expected =
    hintedPrimary === undefined ? undefined : STT_EXPECTED_SCRIPT_BY_LANGUAGE.get(hintedPrimary);
  if (expected === undefined) {
    return false;
  }
  const letters =
    countMatches(text, STT_NON_LATIN_LETTER_PATTERN) + countMatches(text, STT_LATIN_LETTER_PATTERN);
  return (
    letters >= STT_MISMATCH_MIN_LETTERS &&
    countMatches(text, expected) / letters < STT_MISMATCH_MIN_SCRIPT_SHARE
  );
}

/**
 * Reads a finished transcript for the signs that a second listening may help: numbers, Latin names
 * inside non-Latin speech, `[unclear]`, a very short or repetitive answer, and the wrong script for
 * the hinted language. Pure; never logs the text.
 */
export function assessTranscriptRisk(
  text: string,
  options: { hintedPrimary?: string | undefined; sizeBytes: number },
): SttRiskAssessment {
  const tokens = tokensOf(text);
  const nonLatin = isNonLatinDominant(text);
  const indexes = riskyTokenIndexes(tokens, nonLatin);
  const riskyTokens = indexes.map((index) => tokens.at(index) ?? '');
  const hasNumbers = tokens.some((token) => isNumberToken(token));
  const hasLatinInNonLatin =
    nonLatin && tokens.some((token) => STT_LATIN_TOKEN_PATTERN.test(coreOf(token)));
  const hasUnclear = tokens.some((token) => isUnclearToken(token));
  const isVeryShort =
    tokens.length <= STT_SHORT_MAX_TOKENS && options.sizeBytes >= STT_SHORT_MIN_BYTES;
  const repetitive = isRepetitive(tokens);
  const mismatch = isScriptMismatch(text, options.hintedPrimary);
  const score = Math.min(
    1,
    (hasNumbers ? STT_RISK_WEIGHT_NUMBERS : 0) +
      (hasLatinInNonLatin ? STT_RISK_WEIGHT_LATIN_IN_NON_LATIN : 0) +
      (hasUnclear ? STT_RISK_WEIGHT_UNCLEAR : 0) +
      (isVeryShort ? STT_RISK_WEIGHT_SHORT : 0) +
      (repetitive ? STT_RISK_WEIGHT_REPETITIVE : 0) +
      (mismatch ? STT_RISK_WEIGHT_LANGUAGE_MISMATCH : 0),
  );
  return {
    score,
    hasNumbers,
    hasLatinInNonLatin,
    hasUnclear,
    isVeryShort,
    isRepetitive: repetitive,
    isLanguageMismatch: mismatch,
    riskyTokens,
  };
}

/** Changed regions between two token lists (longest common subsequence, common ends trimmed first). */
function hunksBetween(a: readonly string[], b: readonly string[]): SttHunk[] | null {
  let start = 0;
  while (start < a.length && start < b.length && a.at(start) === b.at(start)) {
    start += 1;
  }
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA -= 1;
    endB -= 1;
  }
  const rows = endA - start;
  const cols = endB - start;
  if (rows * cols > STT_RECHECK_MAX_ALIGN_TOKENS * STT_RECHECK_MAX_ALIGN_TOKENS) {
    return null;
  }
  const width = cols + 1;
  const table = new Uint16Array((rows + 1) * width);
  for (let i = rows - 1; i >= 0; i -= 1) {
    for (let j = cols - 1; j >= 0; j -= 1) {
      table[i * width + j] =
        a[start + i] === b[start + j]
          ? (table[(i + 1) * width + j + 1] ?? 0) + 1
          : Math.max(table[(i + 1) * width + j] ?? 0, table[i * width + j + 1] ?? 0);
    }
  }
  const hunks: SttHunk[] = [];
  let i = 0;
  let j = 0;
  let open: SttHunk | null = null;
  const close = (): void => {
    if (open !== null) {
      hunks.push(open);
      open = null;
    }
  };
  while (i < rows || j < cols) {
    if (i < rows && j < cols && a[start + i] === b[start + j]) {
      close();
      i += 1;
      j += 1;
      continue;
    }
    open ??= { aStart: start + i, aEnd: start + i, bStart: start + j, bEnd: start + j };
    const down = i < rows ? (table[(i + 1) * width + j] ?? 0) : -1;
    const right = j < cols ? (table[i * width + j + 1] ?? 0) : -1;
    if (down >= right && i < rows) {
      i += 1;
      open.aEnd = start + i;
    } else {
      j += 1;
      open.bEnd = start + j;
    }
  }
  close();
  return hunks;
}

function lengthRatioOk(first: string, second: string, min: number, max: number): boolean {
  const ratio = second.length / Math.max(1, first.length);
  return ratio >= min && ratio <= max;
}

function isHunkAllowed(
  hunk: SttHunk,
  second: readonly string[],
  risky: readonly number[],
): boolean {
  if (
    hunk.aEnd - hunk.aStart > STT_RECHECK_MAX_HUNK_TOKENS ||
    hunk.bEnd - hunk.bStart > STT_RECHECK_MAX_HUNK_TOKENS
  ) {
    return false;
  }
  const from = hunk.aStart - STT_RECHECK_NEIGHBOUR_TOKENS;
  const to = Math.max(hunk.aEnd - 1, hunk.aStart) + STT_RECHECK_NEIGHBOUR_TOKENS;
  if (risky.some((index) => index >= from && index <= to)) {
    return true;
  }
  const inserted = second.slice(hunk.bStart, hunk.bEnd);
  return inserted.length > 0 && inserted.every((token) => isRiskyToken(token, false));
}

/** What a second pass answers, made safe: control characters removed, trimmed. */
export function cleanRecheckAnswer(raw: string): string {
  return raw
    .replaceAll(STT_CONTEXT_CONTROL_PATTERN, (char) => (char === '\n' || char === '\t' ? char : ''))
    .trim();
}

/**
 * Whether the second transcript may replace the first. Accepted only when it passes the same cleaning
 * (no refusal, no echoed tags or fences), keeps the script, the length band and every word outside the
 * risky spans, and changes no more than a bounded share in bounded spans. Otherwise the first stays.
 */
export function acceptRecheck(
  first: string,
  secondRaw: string,
  risk: SttRiskAssessment,
  options: { hintedPrimary?: string | undefined },
): SttRecheckVerdict {
  const second = cleanRecheckAnswer(secondRaw);
  if (second.length === 0) {
    return { accepted: false, reason: 'empty' };
  }
  if (STT_RECHECK_FORBIDDEN_PATTERN.test(second) || isModelAudioRefusal(second)) {
    return { accepted: false, reason: 'not-a-transcript' };
  }
  const a = tokensOf(first);
  const b = tokensOf(second);
  if (a.join(' ') === b.join(' ')) {
    return { accepted: false, reason: 'unchanged' };
  }
  if (risk.isLanguageMismatch) {
    const expected =
      options.hintedPrimary === undefined
        ? undefined
        : STT_EXPECTED_SCRIPT_BY_LANGUAGE.get(options.hintedPrimary);
    const fixed = expected !== undefined && !isScriptMismatch(second, options.hintedPrimary);
    return fixed &&
      lengthRatioOk(
        first,
        second,
        STT_RECHECK_MISMATCH_MIN_LENGTH_RATIO,
        STT_RECHECK_MISMATCH_MAX_LENGTH_RATIO,
      )
      ? { accepted: true, text: second }
      : { accepted: false, reason: 'mismatch-not-fixed' };
  }
  if (!lengthRatioOk(first, second, STT_RECHECK_MIN_LENGTH_RATIO, STT_RECHECK_MAX_LENGTH_RATIO)) {
    return { accepted: false, reason: 'length' };
  }
  if (isNonLatinDominant(first) !== isNonLatinDominant(second)) {
    return { accepted: false, reason: 'script' };
  }
  const hunks = hunksBetween(a, b);
  if (hunks === null) {
    return { accepted: false, reason: 'too-long' };
  }
  const risky = riskyTokenIndexes(a, isNonLatinDominant(first));
  if (!hunks.every((hunk) => isHunkAllowed(hunk, b, risky))) {
    return { accepted: false, reason: 'outside-risky-spans' };
  }
  const changed = hunks.reduce(
    (sum, hunk) => sum + Math.max(hunk.aEnd - hunk.aStart, hunk.bEnd - hunk.bStart),
    0,
  );
  return changed / Math.max(1, a.length) > STT_RECHECK_MAX_CHANGED_SHARE
    ? { accepted: false, reason: 'rewrite' }
    : { accepted: true, text: second };
}
