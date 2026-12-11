import type { ChatStreamService } from '../services/chat-stream.service';
import type { AssembledContext } from './context.types';

/** One interim bubble as the `assistant_segment` stream frame carries it. */
export type AnswerSegment = {
  /** Position in the answer, from 0. */
  index: number;
  text: string;
};

export type KeepAnswerSegmentInput = {
  /** The answer's bubbles so far; the new one is pushed onto it. */
  segments: string[];
  /** What the model wrote in a turn that also asked for a tool. */
  content: string;
  context: AssembledContext;
  threadId: string | undefined;
  stream: Pick<ChatStreamService, 'emitAssistantSegment'> | undefined;
};
