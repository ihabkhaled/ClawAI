import type {
  AnswerPreviewSink,
  StreamedReplyAssembler,
  StreamedToolCallSlot,
} from '../types/answer-preview.types';
import { asList, asObject, asText, streamedFailure } from './streamed-reply-fields.utility';

/**
 * Rebuilds a Chat Completions reply from its chunks. `usage` and every top-level field are passed through as the
 * provider sent them, so the buffered parser and its usage extractors read the same numbers.
 */
export function createOpenAiChatAssembler(sink: AnswerPreviewSink): StreamedReplyAssembler {
  const top = new Map<string, unknown>();
  const texts = new Map<string, string>();
  const extras = new Map<string, unknown>();
  const calls = new Map<number, StreamedToolCallSlot>();
  let usage: Record<string, unknown> | undefined;
  let finishReason: string | undefined;
  let sawDone = false;

  return {
    push(frame) {
      const failure = asObject(frame['error']);
      if (failure !== undefined) throw streamedFailure(failure);
      const { choices, usage: frameUsage, object: _object, ...rest } = frame;
      for (const [key, value] of Object.entries(rest)) {
        if (value !== null && value !== undefined) top.set(key, value);
      }
      usage = asObject(frameUsage) ?? usage;
      const choice = asObject(asList(choices)[0]);
      finishReason = asText(choice?.['finish_reason']) ?? finishReason;
      const delta = asObject(choice?.['delta']);
      if (delta === undefined) return;
      for (const [key, value] of Object.entries(delta)) {
        if (key === 'tool_calls') {
          const entries = asList(value);
          if (entries.length > 0) sink.toolCall();
          for (const [position, entry] of entries.entries()) addCall(calls, entry, position);
        } else if (typeof value === 'string' && key !== 'role') {
          texts.set(key, `${texts.get(key) ?? ''}${value}`);
          if (key === 'content' && value !== '') sink.text(value);
        } else if (value !== null && value !== undefined) {
          extras.set(key, value);
        }
      }
    },
    done() {
      sawDone = true;
    },
    result() {
      // `finish_reason` alone is not the end: the usage chunk follows it, and a reply without it would be billed
      // on an estimate.
      if (finishReason === undefined || (!sawDone && usage === undefined)) return undefined;
      const toolCalls = [...calls.entries()]
        .sort(([a], [b]) => a - b)
        .map(([, slot]) => ({
          ...Object.fromEntries(slot.call),
          function: { ...Object.fromEntries(slot.fn), arguments: slot.args },
        }));
      return {
        ...Object.fromEntries(top),
        object: 'chat.completion',
        choices: [
          {
            index: 0,
            finish_reason: finishReason,
            message: {
              content: null,
              ...Object.fromEntries(extras),
              ...Object.fromEntries(texts),
              role: 'assistant',
              ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
            },
          },
        ],
        ...(usage === undefined ? {} : { usage }),
      };
    },
  };
}

function addCall(calls: Map<number, StreamedToolCallSlot>, raw: unknown, position: number): void {
  const entry = asObject(raw);
  if (entry === undefined) return;
  const { index, function: fnRaw, ...rest } = entry;
  const slot =
    typeof index === 'number' ? index : unindexedSlot(calls, asText(rest['id']), position);
  const current = calls.get(slot) ?? {
    call: new Map<string, unknown>(),
    fn: new Map<string, unknown>(),
    args: '',
  };
  for (const [key, value] of Object.entries(rest)) {
    if (value !== null && value !== undefined && value !== '') current.call.set(key, value);
  }
  const fn = asObject(fnRaw) ?? {};
  const name = asText(fn['name']);
  if (name !== undefined && name !== '') current.fn.set('name', name);
  current.args += asText(fn['arguments']) ?? '';
  calls.set(slot, current);
}

// Gemini sends parallel calls with no `index`: the id says which call a delta continues.
function unindexedSlot(
  calls: Map<number, StreamedToolCallSlot>,
  id: string | undefined,
  position: number,
): number {
  if (id === undefined || id === '') return position;
  for (const [slot, current] of calls) {
    if (current.call.get('id') === id) return slot;
  }
  return Math.max(-1, ...calls.keys()) + 1;
}

/** A Responses stream ends with the whole response object; that object is the buffered reply. */
export function createResponsesAssembler(sink: AnswerPreviewSink): StreamedReplyAssembler {
  let response: Record<string, unknown> | undefined;
  return {
    push(frame) {
      const type = asText(frame['type']);
      if (type === 'response.output_text.delta') {
        sink.text(asText(frame['delta']) ?? '');
      } else if (
        type === 'response.output_item.added' &&
        asText(asObject(frame['item'])?.['type']) === 'function_call'
      ) {
        sink.toolCall();
      } else if (type === 'response.completed' || type === 'response.incomplete') {
        response = asObject(frame['response']);
      } else if (type === 'response.failed' || type === 'error') {
        const failed = asObject(asObject(frame['response'])?.['error']);
        throw streamedFailure(failed ?? asObject(frame['error']) ?? frame);
      }
    },
    done() {},
    result: () => response,
  };
}
