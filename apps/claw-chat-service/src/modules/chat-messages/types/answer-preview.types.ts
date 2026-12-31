import type { HttpResponse } from '../../../common/types';
import type { StreamedReplyShape } from '../enums/streamed-reply-shape.enum';

/**
 * Where a coding agent's answer is shown while the model writes it (ADR-337). Never read by the reply parser or the
 * stored message. The one billing use is `shown`: a call the owner stopped is charged for the words already shown.
 */
export type AnswerPreviewSink = {
  /** A piece of answer text, never reasoning. */
  text: (delta: string) => void;
  /** The model started a tool call: what was shown is withdrawn and nothing more is shown for this call. */
  toolCall: () => void;
  /** The text the run journal accepted, so the owner could read it. Waits for the writes in flight. */
  shown: () => Promise<string>;
};

/** A provider reply rebuilt from its stream, in the shape the buffered parser already reads. */
export type StreamedReplyAssembler = {
  /** One parsed `data:` frame. Throws the provider's own failure for an error frame. */
  push: (frame: Record<string, unknown>) => void;
  /** The `[DONE]` marker. */
  done: () => void;
  /** The whole reply, or undefined when the stream stopped before the provider finished it. */
  result: () => unknown;
};

export type StreamedReplyShapeSink = {
  shape: StreamedReplyShape;
  sink: AnswerPreviewSink;
};

export type StreamedProviderRequest = {
  url: string;
  headers?: Record<string, string>;
  body: object;
  timeoutMs: number;
  signal?: AbortSignal;
  allowedHosts?: ReadonlySet<string>;
};

export type StreamedProviderReply<T> = HttpResponse<T>;

/** One tool call being put back together from its stream deltas. */
export type StreamedToolCallSlot = {
  call: Map<string, unknown>;
  fn: Map<string, unknown>;
  args: string;
};
