import { describe, expect, it } from 'vitest';

import {
  ANSWER_PREVIEW_HOLDBACK_CHARS,
  ANSWER_PREVIEW_MAX_CHARS,
} from '../../constants/answer-preview.constants';
import { AnswerPreviewGate } from '../answer-preview-gate.utility';

const tail = ' '.repeat(ANSWER_PREVIEW_HOLDBACK_CHARS);

/** Everything a viewer would have seen, fed one character at a time. */
function shown(text: string): string {
  const gate = new AnswerPreviewGate();
  let seen = '';
  for (const character of `${text}${tail}`) {
    gate.push(character);
    seen += gate.take();
  }
  return seen;
}

describe('AnswerPreviewGate', () => {
  it('shows prose and code, holding the newest characters back', () => {
    expect(shown('Here is a list: [1, 2] and `a < b`.')).toContain('[1, 2] and `a < b`.');
    const gate = new AnswerPreviewGate();
    gate.push('short');
    expect(gate.take()).toBe('');
  });

  it.each([
    '<tool_call>{"name":"x","content":"SECRET"}',
    '<think>SECRET',
    '<function=write>SECRET',
    '<|tool_call|>SECRET',
    '[TOOL_CALLS] SECRET',
    'functools[SECRET',
    'to=functions.write SECRET',
    '{"arguments":{"content":"SECRET"},"toolName":"x"}',
    '```json\n{\n  "content": "SECRET"',
    '\n  {\nSECRET',
    'run it: { "content": "SECRET"',
  ])('never shows what follows a tool or reasoning marker: %j', (leak) => {
    const seen = shown(`I will do that.\n${leak}`);

    expect(seen).toContain('I will do that.');
    expect(seen).not.toContain('SECRET');
  });

  it('stops at its size limit and never splits a surrogate pair', () => {
    const gate = new AnswerPreviewGate();
    gate.push(`${'a'.repeat(ANSWER_PREVIEW_MAX_CHARS - 1)}\u{1F600}${tail}`);
    expect(gate.take()).toBe('a'.repeat(ANSWER_PREVIEW_MAX_CHARS - 1));
    gate.push('more');
    expect(gate.take()).toBe('');
  });

  it('scans a hostile answer in linear time', () => {
    const gate = new AnswerPreviewGate();
    gate.push('<'.concat(' '.repeat(7_000), '{', ' '.repeat(7_000)));
    const started = performance.now();
    for (let round = 0; round < 100; round += 1) gate.take();

    expect(performance.now() - started).toBeLessThan(1_000);
  });
});
