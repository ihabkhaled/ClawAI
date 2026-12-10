// OpenAI asks for a turn's reasoning items back with its tool results, and with
// `store: false` we are the only ones holding them. A tool loop keeps nothing of
// a round but its calls, so the items ride on a call's `extra_content`, the same
// slot Gemini's thought signature uses; the request translator replays them.

import { asRecord } from '@claw/shared-utilities';

import { OPENAI_EXTRA_CONTENT_KEY } from '../constants/openai-responses.constants';
import type { OpenAiResponsesTranslatedResponse } from '../types/openai-responses-response.types';
import type { StreamEventTranslator } from '../types/provider-stream.types';
import { fromOpenAiResponsesResponse } from './openai-responses-response.utility';
import { createOpenAiResponsesStreamTranslator } from './openai-responses-stream.utility';

function carrying(reasoningItems: readonly unknown[]): Record<string, unknown> {
  return { [OPENAI_EXTRA_CONTENT_KEY]: { reasoning_items: reasoningItems } };
}

// Each call gets the reasoning that came just before it, so a replay keeps the order.
function reasoningByCallId(output: unknown): Map<string, unknown[]> {
  const byCall = new Map<string, unknown[]>();
  let pending: unknown[] = [];
  for (const entry of Array.isArray(output) ? output : []) {
    const item = asRecord(entry);
    const callId = item?.['call_id'];
    if (item?.['type'] === 'reasoning') {
      pending.push(item);
    } else if (item?.['type'] === 'function_call' && typeof callId === 'string') {
      byCall.set(callId, pending);
      pending = [];
    }
  }
  return byCall;
}

/** Buffered reply: translated, with the reasoning items on the tool calls they led to. */
export function readOpenAiResponsesReply(raw: unknown): OpenAiResponsesTranslatedResponse {
  const response = fromOpenAiResponsesResponse(raw);
  const byCall = reasoningByCallId(asRecord(raw)?.['output']);
  return {
    ...response,
    choices: response.choices.map((choice) => {
      const { message } = choice;
      if (message?.tool_calls === undefined) {
        return choice;
      }
      const toolCalls = message.tool_calls.map((call) => {
        const items = byCall.get(call.id ?? '') ?? [];
        return items.length === 0 ? call : { ...call, extra_content: carrying(items) };
      });
      return { ...choice, message: { ...message, tool_calls: toolCalls } };
    }),
  };
}

/** Streamed reply: the same, on the chunk that opens the call the reasoning led to. */
export function createReasoningAwareResponsesTranslator(): StreamEventTranslator {
  const translate = createOpenAiResponsesStreamTranslator();
  let pending: unknown[] = [];
  return (event: unknown): readonly unknown[] => {
    const record = asRecord(event);
    const item = asRecord(record?.['item']);
    if (record?.['type'] === 'response.output_item.done' && item?.['type'] === 'reasoning') {
      pending.push(item);
    }
    return translate(event).map((chunk) => {
      const [choice] = chunk.choices;
      const [call] = choice?.delta.tool_calls ?? [];
      if (choice === undefined || call?.type === undefined || pending.length === 0) {
        return chunk;
      }
      const extraContent = carrying(pending);
      pending = [];
      return {
        ...chunk,
        choices: [{ ...choice, delta: { tool_calls: [{ ...call, extra_content: extraContent }] } }],
      };
    });
  };
}
