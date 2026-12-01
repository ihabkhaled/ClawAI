// What one clip edge fell on (the ground truth). Word times come from a local speech model the
// product never uses; whether a sentence ends between two words is voted on by two sources: that
// model's own punctuation, and a punctuation model that reads only the bare words.

/** A word time from a speech model is only this exact. */
export const DEFAULT_TOLERANCE_S = 0.35;
/** A silence this long ends a thought whatever the punctuation says. */
const LONG_SILENCE_S = 1.5;
const SENTENCE_END = /[.?!…。？！؟۔]["'”’»)\]]*$/u;
const CLAUSE_END = /[,;:،؛、，；：—-]["'”’»)\]]*$/u;
const ABBREVIATION = /^(?:dr|mr|mrs|ms|prof|st|vs)\.$/iu;
const STARTS_LOWERCASE = /^[^\p{L}\p{N}]*\p{Ll}/u;

/** Both sources end a sentence here, or the speaker was silent for a long time. */
export const SENTENCE = 'sentence';
/** One source of the two ends a sentence here. */
export const ONE = 'one';
export const CLAUSE = 'clause';
/** Neither source puts any mark here: the cut is inside a sentence. */
export const MID = 'mid';
const RANK = { [SENTENCE]: 3, [ONE]: 2, [CLAUSE]: 1, [MID]: 0 };

/** "...right. and then": the speech model itself says the sentence went on. */
function speechModelEnds(word, next) {
  return SENTENCE_END.test(word.w) && !ABBREVIATION.test(word.w) && !STARTS_LOWERCASE.test(next.w);
}

function kindOfGap(word, next, label) {
  if (next.s - word.e >= LONG_SILENCE_S) return SENTENCE;
  const votes = Number(speechModelEnds(word, next)) + Number(label?.end ?? false);
  if (votes === 2) return SENTENCE;
  if (votes === 1) return label === undefined ? SENTENCE : ONE;
  return CLAUSE_END.test(word.w) || CLAUSE_END.test(label?.mark ?? '') ? CLAUSE : MID;
}

/**
 * Every place between two words (and both ends of the file), with what it is. `labels` are the
 * punctuation model's answers, one per word; without them the speech model decides alone.
 */
export function truthGaps(words, durationS, labels) {
  const gaps = [{ from: 0, to: words.at(0)?.s ?? durationS, kind: SENTENCE, at: -1 }];
  for (let index = 0; index + 1 < words.length; index += 1) {
    const word = words[index];
    const next = words[index + 1];
    gaps.push({
      from: word.e,
      to: next.s,
      kind: kindOfGap(word, next, labels?.[index]),
      at: index,
    });
  }
  gaps.push({ from: words.at(-1)?.e ?? 0, to: durationS, kind: SENTENCE, at: words.length - 1 });
  return gaps.map((gap) => ({
    ...gap,
    from: Math.min(gap.from, gap.to),
    to: Math.max(gap.from, gap.to),
  }));
}

/** The best kind of any gap within the tolerance of the cut; a cut inside speech is `mid`. */
export function scoreEdge(gaps, seconds, tolerance = DEFAULT_TOLERANCE_S) {
  let best = MID;
  for (const gap of gaps) {
    if (gap.from - tolerance > seconds) break;
    if (gap.to + tolerance >= seconds && RANK[gap.kind] > RANK[best]) best = gap.kind;
  }
  return best;
}

/** The words around a cut, with the cut marked, for checking the score by eye. */
export function context(words, seconds, size = 9) {
  let at = words.findIndex((word) => (word.s + word.e) / 2 >= seconds);
  if (at < 0) at = words.length;
  const text = (from, to) =>
    words
      .slice(Math.max(0, from), to)
      .map((word) => word.w)
      .join(' ');
  return `${text(at - size, at)} || ${text(at, at + size)}`;
}
