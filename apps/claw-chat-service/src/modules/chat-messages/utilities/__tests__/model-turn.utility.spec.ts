import { describe, expect, it } from 'vitest';

import { ModelTurnKind } from '../../enums/model-turn-kind.enum';
import type { LlmResponse } from '../../types/execution.types';
import type { ModelTurnInput } from '../../types/model-turn.types';
import type { NormalizedToolCall } from '../../types/provider-tool.types';
import { buildTruncationMetaPart } from '../answer-outcome-metadata.utility';
import { classifyModelTurn, isUnansweredTurn } from '../model-turn.utility';

const CALL: NormalizedToolCall = {
  callId: 'c1',
  nativeName: 'workspace_files',
  toolName: 'workspace.files',
  toolVersion: '2.0.0',
  operation: 'list',
  targetId: 'target:workspace',
  arguments: {},
};

const SEARCH = { name: 'web_search', argumentsText: '{"query":"x"}' };

describe('classifyModelTurn', () => {
  it.each<[string, ModelTurnInput, ModelTurnKind]>([
    ['text', { content: 'Paris.', finishReason: 'stop' }, ModelTurnKind.ANSWERED],
    ['text with no finish reason', { content: 'Paris.' }, ModelTurnKind.ANSWERED],
    [
      'a tool call with no text',
      { content: '', toolCalls: [CALL], finishReason: 'tool_calls' },
      ModelTurnKind.TOOL_REQUEST,
    ],
    [
      'a tool call beside text',
      { content: 'Let me look.', toolCalls: [CALL] },
      ModelTurnKind.TOOL_REQUEST,
    ],
    [
      'a tool call on a cut-off turn',
      { content: '', toolCalls: [CALL], finishReason: 'length' },
      ModelTurnKind.TOOL_REQUEST,
    ],
    [
      'only a web search nobody offered',
      { content: '', requestedTools: [SEARCH] },
      ModelTurnKind.SEARCH_REQUEST,
    ],
    [
      'only some other tool nobody offered',
      { content: '', requestedTools: [{ name: 'send_mail', argumentsText: '{}' }] },
      ModelTurnKind.EMPTY,
    ],
    [
      'text beside a web search nobody offered',
      { content: 'I will search.', requestedTools: [SEARCH] },
      ModelTurnKind.ANSWERED,
    ],
    ['nothing', { content: '', finishReason: 'stop' }, ModelTurnKind.EMPTY],
    ['whitespace', { content: ' \n\t ' }, ModelTurnKind.EMPTY],
    ['nothing, cut off', { content: '', finishReason: 'length' }, ModelTurnKind.EMPTY],
    ['an empty tool list', { content: '', toolCalls: [] }, ModelTurnKind.EMPTY],
    [
      'thinking and no answer',
      { content: '', reasoning: 'Hmm.', finishReason: 'length' },
      ModelTurnKind.REASONING_ONLY,
    ],
    ['blank thinking', { content: '', reasoning: '  ' }, ModelTurnKind.EMPTY],
    [
      'text cut at the limit',
      { content: 'Once upon', finishReason: 'length' },
      ModelTurnKind.CUT_OFF,
    ],
    [
      'an unmapped max_tokens',
      { content: 'Once upon', finishReason: 'max_tokens' },
      ModelTurnKind.CUT_OFF,
    ],
    ['a paused turn', { content: 'Searching.', finishReason: 'pause_turn' }, ModelTurnKind.PAUSED],
    [
      'a filtered reply',
      { content: 'I cannot.', finishReason: 'content_filter' },
      ModelTurnKind.REFUSED,
    ],
    ['an Anthropic refusal', { content: 'No.', finishReason: 'refusal' }, ModelTurnKind.REFUSED],
    ['a Gemini safety block', { content: '', finishReason: 'safety' }, ModelTurnKind.REFUSED],
    [
      'an error body sent as the answer',
      { content: '{"error":{"code":429,"message":"busy"}}', finishReason: 'stop' },
      ModelTurnKind.PROVIDER_ERROR,
    ],
    [
      'a Stop with partial text',
      { content: 'Once', finishReason: 'cancelled' },
      ModelTurnKind.CANCELLED,
    ],
    ['a Stop before any text', { content: '', cancelled: true }, ModelTurnKind.CANCELLED],
    [
      'a Stop on a tool call',
      { content: '', toolCalls: [CALL], finishReason: 'cancelled' },
      ModelTurnKind.CANCELLED,
    ],
  ])('reads %s', (_name, turn, kind) => {
    expect(classifyModelTurn(turn).kind).toBe(kind);
  });

  it('hands out tool calls only for a turn that is asking for them', () => {
    expect(classifyModelTurn({ content: '', toolCalls: [CALL] }).toolCalls).toEqual([CALL]);
    expect(
      classifyModelTurn({ content: '', toolCalls: [CALL], finishReason: 'cancelled' }).toolCalls,
    ).toEqual([]);
  });

  it('keeps the cut-off fact on a turn of another kind', () => {
    expect(classifyModelTurn({ content: '', finishReason: 'length' }).cutOff).toBe(true);
    expect(classifyModelTurn({ content: 'a', finishReason: 'MAX_TOKENS' }).cutOff).toBe(true);
    expect(classifyModelTurn({ content: 'a', finishReason: 'stop' }).cutOff).toBe(false);
  });

  it.each<[string, ModelTurnInput, boolean]>([
    ['empty', { content: '' }, true],
    ['thinking only', { content: '', reasoning: 'x' }, true],
    ['blocked with no text', { content: '', finishReason: 'content_filter' }, true],
    ['a refusal in words', { content: 'No.', finishReason: 'content_filter' }, false],
    ['a tool request', { content: '', toolCalls: [CALL] }, false],
    ['a search request', { content: '', requestedTools: [SEARCH] }, false],
    ['a stopped turn', { content: '', cancelled: true }, false],
    ['an answer', { content: 'Yes.' }, false],
  ])('calls %s unanswered: %o', (_name, turn, unanswered) => {
    expect(isUnansweredTurn(classifyModelTurn(turn))).toBe(unanswered);
  });

  it('shows the truncation banner for every spelling of a length stop', () => {
    const banner = (finishReason: string): Record<string, unknown> =>
      buildTruncationMetaPart({ content: 'Once upon', finishReason } as LlmResponse);
    expect(banner('length')).toEqual({ truncatedAtContextLimit: true });
    expect(banner('max_tokens')).toEqual({ truncatedAtContextLimit: true });
    expect(banner('stop')).toEqual({});
  });
});
