import { authorDraftSchema } from '../../types/generation-pipeline.types';
import { describeOutputFailure } from '../describe-output-failure.utility';
import { parseModelJson } from '../parse-model-json.utility';
import {
  firstOpeningTagAt,
  lastClosingTag,
  removeReasoningBlocks,
} from '../reasoning-tag-scan.utility';
import { stripReasoningBlocks } from '../strip-reasoning-blocks.utility';
import { elapsedMs, parityCases } from './linear-text.fixtures';

// The three regexes these scans replaced (2026-11-29). A reply made of opening tags with no `>` or
// no closing tag re-read the rest of the reply from every tag, so they cost the square of the reply.
// On short texts they are fast, so they serve as the reference here.
const OLD_BLOCK = /<(think|thinking|thought|reasoning|reflection)\b[^>]*>[\s\S]*?<\/\1\s*>/giu;
const OLD_CLOSE = /<\/(?:think|thinking|thought|reasoning|reflection)\s*>/giu;
const OLD_OPEN = /<(?:think|thinking|thought|reasoning|reflection)\b[^>]*>/iu;

function oldStrip(text: string): { answer: string; unfinished: boolean } {
  let answer = text.replaceAll(OLD_BLOCK, '');
  const closings = [...answer.matchAll(OLD_CLOSE)];
  const lastClosing = closings.at(-1);
  if (lastClosing) answer = answer.slice(lastClosing.index + lastClosing[0].length);
  const opening = OLD_OPEN.exec(answer);
  return {
    answer: (opening ? answer.slice(0, opening.index) : answer).trim(),
    unfinished: opening !== null,
  };
}

const BUDGET_MS = 500;
const HOSTILE_CHARS = 200_000;

const PIECES = [
  '<think>',
  '</think>',
  '<think',
  '</think',
  '<think ',
  '</think ',
  '<think x="1">',
  '<thinking>',
  '</thinking>',
  '<THINK>',
  '</ThInK >',
  '<thought>',
  '</thought\n>',
  '<reasoning>',
  '</reasoning>',
  '<reflection>',
  '</reflection>',
  '<reaſoning>',
  '</REAſONING>',
  '<thinK>',
  '</thinK>',
  '<think_>',
  '<think->',
  '<thinks>',
  '<thin',
  '>',
  '<',
  '/',
  ' ',
  '\n',
  ' ',
  'answer',
  '{"a":1}',
];

describe('the reasoning scans match the regexes they replaced', () => {
  it('stripReasoningBlocks on 60,000 generated replies', () => {
    let unfinished = 0;
    let stripped = 0;
    for (const text of parityCases(71, PIECES, 12, 60_000)) {
      const expected = oldStrip(text);
      expect(stripReasoningBlocks(text), JSON.stringify(text)).toEqual(expected);
      if (expected.unfinished) unfinished += 1;
      if (expected.answer !== text.trim()) stripped += 1;
    }
    // The generator must reach both branches often, or the parity proves nothing.
    expect(unfinished).toBeGreaterThan(2_000);
    expect(stripped).toBeGreaterThan(2_000);
  });

  it('each step on its own', () => {
    for (const text of parityCases(73, PIECES, 12, 30_000)) {
      expect(removeReasoningBlocks(text), JSON.stringify(text)).toBe(
        text.replaceAll(OLD_BLOCK, ''),
      );
      const lastClosing = [...text.matchAll(OLD_CLOSE)].at(-1);
      expect(lastClosing === undefined ? null : lastClosingTag(text)?.end).toBe(
        lastClosing === undefined ? null : lastClosing.index + lastClosing[0].length,
      );
      expect(firstOpeningTagAt(text), JSON.stringify(text)).toBe(OLD_OPEN.exec(text)?.index ?? -1);
    }
  });

  it('keeps the documented cases', () => {
    expect(stripReasoningBlocks('<think>plan</think>{"a":1}')).toEqual({
      answer: '{"a":1}',
      unfinished: false,
    });
    expect(stripReasoningBlocks('plan</think> {"a":1}')).toEqual({
      answer: '{"a":1}',
      unfinished: false,
    });
    expect(stripReasoningBlocks('{"a":1} <thinking>still going')).toEqual({
      answer: '{"a":1}',
      unfinished: true,
    });
    expect(stripReasoningBlocks('<THINK>x</think> kept <Thought>y</THOUGHT>')).toEqual({
      answer: 'kept',
      unfinished: false,
    });
  });
});

describe('a hostile reply is read within the budget', () => {
  it.each([
    ['opening tags with no >', '<think '.repeat(HOSTILE_CHARS / 7)],
    ['opening tags that never close', '<think>'.repeat(HOSTILE_CHARS / 7)],
    ['opening tags, then a bare <', '<think><'.repeat(HOSTILE_CHARS / 8)],
    ['two names, no >', '<thinking <think '.repeat(HOSTILE_CHARS / 17)],
    [
      'opening tags and closing tags of another name',
      `${'<think>'.repeat(HOSTILE_CHARS / 14)}${'</thinking>'.repeat(HOSTILE_CHARS / 22)}`,
    ],
    ['closing tags followed by blanks', `</think${' '.repeat(HOSTILE_CHARS)}x`],
    ['closing tags with no >', '</think '.repeat(HOSTILE_CHARS / 8)],
  ])('stripReasoningBlocks reads %s (200,000 characters)', (_name, text) => {
    expect(elapsedMs(() => stripReasoningBlocks(text))).toBeLessThan(BUDGET_MS);
  });

  it('parses and describes a hostile role reply within the budget', () => {
    const reply = '<think '.repeat(HOSTILE_CHARS / 7);
    expect(elapsedMs(() => parseModelJson(reply, authorDraftSchema))).toBeLessThan(BUDGET_MS);
    expect(elapsedMs(() => describeOutputFailure(reply, authorDraftSchema))).toBeLessThan(
      BUDGET_MS,
    );
  });
});
