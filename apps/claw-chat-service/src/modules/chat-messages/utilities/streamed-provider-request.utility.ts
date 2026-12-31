import { HttpStatus } from '@nestjs/common';

import { httpRequest, httpStream } from '../../../common/utilities';
import { STREAM_REFUSAL_PATTERN } from '../constants/streamed-reply.constants';
import { StreamedReplyShape } from '../enums/streamed-reply-shape.enum';
import type {
  AnswerPreviewSink,
  StreamedProviderReply,
  StreamedProviderRequest,
  StreamedReplyAssembler,
  StreamedReplyShapeSink,
} from '../types/answer-preview.types';
import { createAnthropicAssembler } from './streamed-reply-anthropic.utility';
import {
  createOpenAiChatAssembler,
  createResponsesAssembler,
} from './streamed-reply-openai.utility';
import { asObject } from './streamed-reply-fields.utility';

function assemblerFor(shape: StreamedReplyShape, sink: AnswerPreviewSink): StreamedReplyAssembler {
  if (shape === StreamedReplyShape.ANTHROPIC) return createAnthropicAssembler(sink);
  return shape === StreamedReplyShape.OPENAI_RESPONSES
    ? createResponsesAssembler(sink)
    : createOpenAiChatAssembler(sink);
}

function streamingBody(body: object, shape: StreamedReplyShape): object {
  return shape === StreamedReplyShape.OPENAI_CHAT
    ? { ...body, stream: true, stream_options: { include_usage: true } }
    : { ...body, stream: true };
}

/**
 * The buffered provider POST, read as a stream so the answer can be shown while it is written. It resolves to what
 * `httpRequest` would have resolved to for the same call: same status, same body shape, same kind of failure. A
 * stream that stops before the provider finished is a failure, never a short answer.
 */
export async function streamedProviderRequest<T>(
  request: StreamedProviderRequest,
  { shape, sink }: StreamedReplyShapeSink,
): Promise<StreamedProviderReply<T>> {
  const { url, headers, body, timeoutMs, signal, allowedHosts } = request;
  const common = {
    url,
    method: 'POST' as const,
    ...(headers === undefined ? {} : { headers }),
    timeoutMs,
    ...(signal === undefined ? {} : { signal }),
    ...(allowedHosts === undefined ? {} : { allowedHosts }),
  };
  // The buffered call has one total deadline, so the stream gets the same one.
  const stream = await httpStream({
    ...common,
    body: streamingBody(body, shape),
    maxTotalMs: timeoutMs,
  });
  if (!stream.ok) {
    const errorBody = stream.errorBody ?? '';
    return stream.status === HttpStatus.BAD_REQUEST && STREAM_REFUSAL_PATTERN.test(errorBody)
      ? httpRequest<T>({ ...common, body })
      : { status: stream.status, ok: false, data: JSON.parse(errorBody) as T };
  }
  let data: unknown;
  try {
    data = await readReply(stream.chunks, assemblerFor(shape, sink));
  } catch (error: unknown) {
    // Withdraw: a retry of this call would otherwise write its answer after the failed one.
    sink.toolCall();
    throw error;
  }
  return { status: stream.status, ok: true, data: data as T };
}

async function readReply(
  chunks: AsyncIterable<string>,
  assembler: StreamedReplyAssembler,
): Promise<unknown> {
  let pending = '';
  // Kept only until the first `data:` line: a provider that ignores `stream: true` answers with plain JSON.
  let raw = '';
  let framed = false;
  const readLine = (line: string): void => {
    if (!line.startsWith('data:')) return;
    framed = true;
    raw = '';
    const payload = line.slice('data:'.length).trim();
    if (payload === '[DONE]') {
      assembler.done();
      return;
    }
    const frame = asObject(parseFrame(payload));
    if (frame !== undefined) assembler.push(frame);
  };
  for await (const chunk of chunks) {
    if (!framed) raw += chunk;
    pending += chunk;
    const lines = pending.split('\n');
    pending = lines.pop() ?? '';
    for (const line of lines) readLine(line.trim());
  }
  readLine(pending.trim());
  const reply: unknown = framed ? assembler.result() : JSON.parse(raw);
  if (reply === undefined) {
    throw new Error('The provider stream ended before the answer was complete');
  }
  return reply;
}

function parseFrame(payload: string): unknown {
  try {
    return JSON.parse(payload) as unknown;
  } catch {
    return undefined;
  }
}
