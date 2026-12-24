import type { ChatMessage } from '../../../generated/prisma';
import { MAX_FILE_CONTENT_LENGTH } from '../constants/file-content.constants';
import { TEXT_BUDGET_SHORTENED_MARKER } from '../constants/evidence-fit.constants';
import { LONG_OUTPUT_CONTINUE_NOTE } from '../constants/long-input.constants';
import type { AssembledContext } from '../types/context.types';
import type { LlmResponse } from '../types/execution.types';
import { splitBufferedReasoning } from './buffered-reasoning.utility';
import { classifyModelTurn } from './model-turn.utility';

/** Stopped by the length limit with a part of the file written. */
export function isCutFile(response: LlmResponse): boolean {
  const turn = classifyModelTurn(response);
  return turn.cutOff && turn.hasText;
}

/** The part written so far as the model's own turn, and the order to go on where it stopped. */
export function continuationOf(
  context: AssembledContext,
  anchor: ChatMessage,
  written: string,
): AssembledContext {
  const turns: ChatMessage[] = [
    { ...anchor, id: `${anchor.id}:partial`, role: 'ASSISTANT', content: written, metadata: null },
    {
      ...anchor,
      id: `${anchor.id}:continue`,
      role: 'USER',
      content: LONG_OUTPUT_CONTINUE_NOTE,
      metadata: null,
    },
  ];
  return { ...context, threadMessages: [...context.threadMessages, ...turns] };
}

/** A part of a file without the model's thoughts. Its spaces and line ends stay: the next part follows. */
export function writtenPart({ content }: LlmResponse): string {
  const written = splitBufferedReasoning(content).content;
  return written === '' ? content : written;
}

export function joinWritten(first: LlmResponse, next: LlmResponse): LlmResponse {
  return {
    ...first,
    content: `${writtenPart(first)}${writtenPart(next)}`,
    inputTokens: (first.inputTokens ?? 0) + (next.inputTokens ?? 0),
    outputTokens: (first.outputTokens ?? 0) + (next.outputTokens ?? 0),
    latencyMs: first.latencyMs + next.latencyMs,
    finishReason: next.finishReason,
  };
}

/**
 * The context with every file the new one is a whole version of given whole, or the name of the first
 * one that is too long for that: a file with a part missing is never handed over as the file.
 */
export function withWholeSources(
  context: AssembledContext,
): { context: AssembledContext } | { cut: string } {
  const wanted = context.fileWork?.wholeSources ?? [];
  if (wanted.length === 0) {
    return { context };
  }
  const uncut = new Map((context.oversizedFiles ?? []).map((file) => [file.fileId, file.text]));
  const fileContents = context.fileContents.map((file) =>
    wanted.includes(file.id) && uncut.has(file.id)
      ? { ...file, extractedText: uncut.get(file.id) }
      : file,
  );
  const cut = fileContents.find((file) => {
    const text = file.extractedText ?? '';
    const isShort =
      text.length > MAX_FILE_CONTENT_LENGTH || text.includes(TEXT_BUDGET_SHORTENED_MARKER);
    return wanted.includes(file.id) && isShort;
  });
  return cut === undefined ? { context: { ...context, fileContents } } : { cut: cut.filename };
}

/** A file to be written again whole is not read as notes: the writer gets all of it or says no. */
export function isWrittenWhole(context: AssembledContext): boolean {
  const wanted = context.fileWork?.wholeSources ?? [];
  return (context.oversizedFiles ?? []).some((file) => wanted.includes(file.fileId));
}
