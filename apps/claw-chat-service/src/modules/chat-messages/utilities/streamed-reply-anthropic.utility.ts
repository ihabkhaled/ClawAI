import type { AnswerPreviewSink, StreamedReplyAssembler } from '../types/answer-preview.types';
import { asObject, asText, streamedFailure } from './streamed-reply-fields.utility';

/**
 * A tool's arguments. A reply cut inside them (`max_tokens`) leaves half a document, which the buffered API returns as
 * an empty input. Throwing here would lose a finished, paid reply and its usage.
 */
function toolInput(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return {};
  }
}

/** Rebuilds an Anthropic Messages reply from its stream events. */
export function createAnthropicAssembler(sink: AnswerPreviewSink): StreamedReplyAssembler {
  let message: Record<string, unknown> = {};
  let usage: Record<string, unknown> = {};
  const blocks = new Map<number, Record<string, unknown>>();
  const inputs = new Map<number, string>();
  let stopped = false;

  const applyDelta = (index: number, delta: Record<string, unknown>): void => {
    const block = blocks.get(index);
    if (block === undefined) return;
    const type = asText(delta['type']);
    if (type === 'input_json_delta') {
      inputs.set(index, `${inputs.get(index) ?? ''}${asText(delta['partial_json']) ?? ''}`);
    } else if (type === 'text_delta') {
      const text = asText(delta['text']) ?? '';
      block['text'] = `${asText(block['text']) ?? ''}${text}`;
      sink.text(text);
    } else if (type === 'thinking_delta') {
      block['thinking'] = `${asText(block['thinking']) ?? ''}${asText(delta['thinking']) ?? ''}`;
    } else if (type === 'signature_delta') {
      block['signature'] = delta['signature'];
    } else if (type === 'citations_delta') {
      const prior = Array.isArray(block['citations']) ? (block['citations'] as unknown[]) : [];
      block['citations'] = [...prior, delta['citation']];
    }
  };

  const applyEvent = (type: string | undefined, frame: Record<string, unknown>): void => {
    const index = typeof frame['index'] === 'number' ? frame['index'] : 0;
    if (type === 'message_start') {
      message = asObject(frame['message']) ?? {};
      usage = asObject(message['usage']) ?? {};
    } else if (type === 'content_block_start') {
      const block = { ...asObject(frame['content_block']) };
      blocks.set(index, block);
      if (block['type'] === 'tool_use' || block['type'] === 'server_tool_use') sink.toolCall();
    } else if (type === 'content_block_delta') {
      applyDelta(index, asObject(frame['delta']) ?? {});
    } else if (type === 'message_delta') {
      message = { ...message, ...asObject(frame['delta']) };
      const reported = Object.entries(asObject(frame['usage']) ?? {});
      usage = { ...usage, ...Object.fromEntries(reported.filter(([, value]) => value !== null)) };
    } else if (type === 'message_stop') {
      stopped = true;
    }
  };

  return {
    push(frame) {
      const type = asText(frame['type']);
      if (type === 'error') throw streamedFailure(asObject(frame['error']) ?? frame);
      applyEvent(type, frame);
    },
    done() {},
    result() {
      if (!stopped) return undefined;
      const content = [...blocks.entries()]
        .sort(([a], [b]) => a - b)
        .map(([index, block]) => {
          const input = inputs.get(index);
          return input === undefined || input === ''
            ? block
            : { ...block, input: toolInput(input) };
        });
      return { ...message, content, usage };
    },
  };
}
