import { describe, expect, it } from 'vitest';

import { MemoryTextOrigin } from '../../../../common/enums/memory-text-origin.enum';
import type { ChatMessage } from '../../../../generated/prisma';
import type { AssembledContext } from '../../types/context.types';
import type { LlmResponse } from '../../types/execution.types';
import { outsideTextOfSave, outsideTextOfTurn, textOriginPart } from '../memory-origin.utility';

const response = {
  content: 'x',
  provider: 'p',
  model: 'm',
  latencyMs: 1,
} as LlmResponse;
const judged = (context: object, extra: object = {}, toolRows = false): boolean | undefined =>
  outsideTextOfTurn(
    { threadMessages: [], ...context } as unknown as AssembledContext,
    { ...response, ...extra } as LlmResponse,
    toolRows,
  );
const memory = (textOrigin?: MemoryTextOrigin): object => ({
  id: 'm',
  textOrigin,
});
const earlier = (metadata: object): object => ({
  threadMessages: [{ role: 'ASSISTANT', content: 'x', metadata }],
});

describe('what is sent as the origin of a memory made from a turn', () => {
  it.each([
    ['a plain turn', {}],
    ['only the user’s own memories', { memories: [memory(MemoryTextOrigin.OWN)] }],
    ['the user’s own agent records', { threadMessages: [{ role: 'TOOL', content: 'x' }] }],
  ])('is no for %s', (_label, context) => {
    expect(judged(context)).toBe(false);
  });

  it.each([
    ['an outside memory', { memories: [memory(MemoryTextOrigin.OUTSIDE)] }],
    ['a file', { fileContents: [{ filename: 'a.pdf' }] }],
    ['search results', { researchEvidence: [{ url: 'x' }] }],
    ['an earlier answer that used an app', earlier({ pluginCalls: [{}] })],
  ])('is yes for %s', (_label, context) => {
    expect(judged(context)).toBe(true);
  });

  it('is yes when the answer used an app or an agent record holds outside text', () => {
    expect(judged({}, { pluginCalls: [{}] })).toBe(true);
    expect(judged({}, {}, true)).toBe(true);
  });

  it.each([
    ['a memory of unknown origin', { memories: [memory()] }],
    ['a context pack item', { contextPackItems: [{ id: 'p' }] }],
    ['another chat', { crossThread: { selections: [{}] } }],
    ['an earlier answer with only the marker', earlier({ outsideTextUsed: true })],
  ])('is not said for %s', (_label, context) => {
    expect(judged(context)).toBeUndefined();
  });

  it('keeps only a known origin of a retrieved memory', () => {
    expect(textOriginPart({ textOrigin: 'OUTSIDE' })).toEqual({
      textOrigin: 'OUTSIDE',
    });
    expect(textOriginPart({ textOrigin: 'OWN' })).toEqual({
      textOrigin: 'OWN',
    });
    expect(textOriginPart({ textOrigin: null })).toEqual({});
    expect(textOriginPart({})).toEqual({});
  });
});

describe('what is sent as the origin of a memory saved from a chat', () => {
  const row = (id: string, role: string, content: string, metadata: object = {}): ChatMessage =>
    ({ id, role, content, metadata }) as unknown as ChatMessage;
  const saved = (text: string, messages: ChatMessage[], id = 'u2'): boolean | undefined =>
    outsideTextOfSave(
      text,
      messages.find((message) => message.id === id),
      messages,
    );
  const command = row('u2', 'USER', 'remember that I am vegetarian');
  const appAnswer = row('a1', 'ASSISTANT', 'The page says nine.', { pluginCalls: [{}] });

  it('is the user’s own for their own words', () => {
    expect(saved('I am vegetarian', [appAnswer, command])).toBe(false);
    expect(saved('I live in Cairo', [row('u1', 'USER', 'I live in Cairo'), command])).toBe(false);
    expect(saved('I live in Cairo', [row('u2', 'USER', 'I live in Cairo')])).toBe(false);
  });

  it('is outside for text taken from an answer that used outside text', () => {
    expect(saved('The office opens at nine.', [appAnswer, command])).toBe(true);
    expect(saved('The page says nine.', [appAnswer], 'a1')).toBe(true);
    const withFile = row('u1', 'USER', 'sum this up', { fileIds: ['f-1'] });
    expect(saved('Short.', [withFile, row('a2', 'ASSISTANT', 'Short.')], 'a2')).toBe(true);
  });

  it.each([
    ['an answer with no evidence', row('a1', 'ASSISTANT', 'Paris.')],
    ['an answer with only the marker', row('a1', 'ASSISTANT', 'Paris.', { outsideTextUsed: true })],
  ])('is not said for %s', (_label, answer) => {
    expect(saved('Paris.', [answer], 'a1')).toBeUndefined();
    expect(saved('Paris.', [answer, command])).toBeUndefined();
  });

  it('does not take the editor’s attached text for the user’s words', () => {
    const composed = row('u2', 'USER', 'remember this\n\nPORT=1', {
      clientIntent: 'remember this',
    });
    expect(saved('PORT=1', [composed])).toBeUndefined();
  });

  it('is not said without the source message', () => {
    expect(outsideTextOfSave('x', undefined, [command])).toBeUndefined();
  });
});
