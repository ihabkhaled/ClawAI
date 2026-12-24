import {
  DEEP_RESEARCH_EXPLICIT_LANGUAGE,
  DEEP_RESEARCH_LANGUAGE_LOOKBACK_TURNS,
  DEEP_RESEARCH_LATIN_DECIDING_SCORE,
  DEEP_RESEARCH_LATIN_HINTS,
  DEEP_RESEARCH_LATIN_WORDS,
  DEEP_RESEARCH_PERSIAN_LETTERS,
  DEEP_RESEARCH_SCRIPT_DECIDING_SHARE,
  DEEP_RESEARCH_SCRIPT_PATTERNS,
  DEEP_RESEARCH_UKRAINIAN_LETTERS,
} from '../constants/deep-research-language.constants';

/** The language a message asks for in so many words ("answer in English"), or undefined. */
export function explicitLanguageOf(message: string): string | undefined {
  for (const { pattern, names } of DEEP_RESEARCH_EXPLICIT_LANGUAGE) {
    const word = pattern.exec(message)?.[1]?.toLowerCase();
    const tag = word === undefined ? undefined : names.get(word);
    if (tag !== undefined) {
      return tag;
    }
  }
  return undefined;
}

/** Whether a message names a language at all ("pizza recipe in French"), so its answer may be in that one. */
export function namesLanguage(message: string): boolean {
  const words = message.toLowerCase().split(/[^\p{L}]+/u);
  return DEEP_RESEARCH_EXPLICIT_LANGUAGE.some(({ names }) => words.some((word) => names.has(word)));
}

function scriptCounts(text: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { script, pattern } of DEEP_RESEARCH_SCRIPT_PATTERNS) {
    const hits = text.match(pattern)?.length ?? 0;
    if (hits > 0) {
      counts.set(script, hits);
    }
  }
  return counts;
}

function latinLanguageOf(text: string, decidingScore: number): string | undefined {
  const lower = text.toLowerCase();
  const words = lower.split(/[^\p{L}]+/u).filter((word) => word.length > 0);
  const scores: Array<{ tag: string; score: number }> = [];
  for (const [tag, common] of DEEP_RESEARCH_LATIN_WORDS) {
    const hint = DEEP_RESEARCH_LATIN_HINTS.get(tag);
    scores.push({
      tag,
      score:
        words.filter((word) => common.has(word)).length * 2 +
        (hint === undefined ? 0 : (lower.match(hint)?.length ?? 0)),
    });
  }
  scores.sort((a, b) => b.score - a.score);
  const [best, next] = scores;
  return best !== undefined && best.score >= decidingScore && best.score > (next?.score ?? 0)
    ? best.tag
    : undefined;
}

/**
 * The language a text is written in, from its script (and for Latin text its common words), or undefined when unsure.
 * `latinDecidingScore` is how sure a Latin-script guess must be.
 */
export function languageOfText(
  text: string,
  latinDecidingScore = DEEP_RESEARCH_LATIN_DECIDING_SCORE,
): string | undefined {
  const counts = scriptCounts(text);
  const total = [...counts.values()].reduce((sum, count) => sum + count, 0);
  if (total === 0) {
    return undefined;
  }
  const [script, count] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0] ?? ['', 0];
  // Japanese is written with kana beside Han letters, so any kana decides it before Han is counted.
  if (
    (counts.get('kana') ?? 0) > 0 &&
    (counts.get('kana') ?? 0) + (counts.get('han') ?? 0) >= count
  ) {
    return 'ja';
  }
  if (count / total < DEEP_RESEARCH_SCRIPT_DECIDING_SHARE) {
    return undefined;
  }
  switch (script) {
    case 'arabic':
      return DEEP_RESEARCH_PERSIAN_LETTERS.test(text) ? 'fa' : 'ar';
    case 'cyrillic':
      return DEEP_RESEARCH_UKRAINIAN_LETTERS.test(text) ? 'uk' : 'ru';
    case 'devanagari':
      return 'hi';
    case 'thai':
      return 'th';
    case 'hangul':
      return 'ko';
    case 'han':
      return 'zh';
    case 'latin':
      return latinLanguageOf(text, latinDecidingScore);
    default:
      return undefined;
  }
}

/**
 * The language the user's last few messages are written in, newest first. A short one ("best phones this year?") may
 * show none; then the answer it got tells it, because an answer follows its message. What a message asked for ("an email
 * in French") does not count, and neither does the answer to it: that was about that answer.
 */
export function earlierLanguageOf(
  turns: ReadonlyArray<{ role: string; content: string }>,
): string | undefined {
  return turns
    .flatMap((turn, index) => (turn.role === 'USER' ? [{ turn, next: turns.at(index + 1) }] : []))
    .slice(-DEEP_RESEARCH_LANGUAGE_LOOKBACK_TURNS)
    .map(
      ({ turn, next }) =>
        languageOfText(turn.content) ??
        (next?.role === 'ASSISTANT' && !namesLanguage(turn.content)
          ? languageOfText(next.content)
          : undefined),
    )
    .reverse()
    .find((tag) => tag !== undefined);
}

/**
 * The language a report is written in: what the message asks for in words, else the language of the message, else the
 * language of the user's last few earlier turns (for a message that is only a link or a name). Undefined when none is
 * clear, so nothing is sent and research-service keeps its own default.
 */
export function reportLanguageOf(
  message: string,
  earlierTurns: ReadonlyArray<{ role: string; content: string }> = [],
): string | undefined {
  const asked = explicitLanguageOf(message);
  if (asked !== undefined) {
    return asked;
  }
  const own = languageOfText(message);
  if (own !== undefined) {
    return own;
  }
  const earlier = earlierTurns
    .filter((turn) => turn.role === 'USER')
    .slice(-DEEP_RESEARCH_LANGUAGE_LOOKBACK_TURNS)
    .reverse();
  for (const turn of earlier) {
    const tag = explicitLanguageOf(turn.content) ?? languageOfText(turn.content);
    if (tag !== undefined) {
      return tag;
    }
  }
  return undefined;
}
