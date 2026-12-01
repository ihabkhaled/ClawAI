// node --test scripts/qa/highlight-cut-eval/score.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { CLAUSE, MID, ONE, SENTENCE, scoreEdge, truthGaps } from './score.mjs';

const words = (text) =>
  text.split(' ').map((word, index) => ({ w: word, s: index * 2, e: index * 2 + 1 }));
const labels = (marks) => marks.map((mark) => ({ end: mark === '.', mark }));
/** The kind of the gap after word `index`, scored in its middle. */
const after = (gaps, index) => scoreEdge(gaps, index * 2 + 1.5, 0.35);

test('both sources ending a sentence is a sure sentence end', () => {
  const gaps = truthGaps(words('Done. Next'), 3, labels(['.', '']));
  assert.equal(after(gaps, 0), SENTENCE);
});

test('one source alone is marked as one', () => {
  const gaps = truthGaps(words('done Next word'), 5, labels(['.', '', '']));
  assert.equal(after(gaps, 0), ONE);
});

test('a full stop before a lowercase word is not the speech model ending a sentence', () => {
  const gaps = truthGaps(words('done. and more'), 5, labels(['', '', '']));
  assert.equal(after(gaps, 0), MID);
});

test('a comma from either source is a clause break, no mark is mid-sentence', () => {
  const gaps = truthGaps(words('well then go'), 5, labels([',', '', '']));
  assert.equal(after(gaps, 0), CLAUSE);
  assert.equal(after(gaps, 1), MID);
});

test('a long silence is a sentence end whatever the punctuation says', () => {
  const spoken = [
    { w: 'so', s: 0, e: 1 },
    { w: 'anyway', s: 3, e: 4 },
  ];
  assert.equal(scoreEdge(truthGaps(spoken, 4, labels(['', ''])), 2, 0.35), SENTENCE);
});

test('a cut in the middle of a word is mid-sentence', () => {
  const gaps = truthGaps(words('Done. Next'), 3, labels(['.', '']));
  assert.equal(scoreEdge(gaps, 2.5, 0.35), MID);
});
