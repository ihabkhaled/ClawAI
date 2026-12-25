import type { ChatMessage } from '../../../generated/prisma';
import { MemoryTextOrigin } from '../../../common/enums/memory-text-origin.enum';
import { PLUGIN_TAINT_METADATA_KEY } from '../constants/plugin-tools.constants';
import type { AssembledContext, MemoryRecordResponse } from '../types/context.types';
import type { LlmResponse } from '../types/execution.types';
import { previousMessage } from './save-intent.utility';
import { startsTainted, taintedByResponse, usedOutsideText } from './plugin-taint.utility';

/** The origin memory-service returned with a memory, when it says one. */
export function textOriginPart(memory: object): Pick<MemoryRecordResponse, 'textOrigin'> {
  const origin: unknown = Reflect.get(memory, 'textOrigin');
  const known = Object.values(MemoryTextOrigin).find((value) => value === origin);
  return known === undefined ? {} : { textOrigin: known };
}

/** What a stored message proves by itself: the bare marker is left out, as it can stand for a memory alone. */
function withoutMarker(metadata: unknown): Record<string, unknown> {
  return {
    ...(typeof metadata === 'object' ? metadata : null),
    [PLUGIN_TAINT_METADATA_KEY]: false,
  };
}

/** The words the person typed, without what the client composed around them. */
function typedWords(message: ChatMessage): string {
  const intent = (message.metadata as Record<string, unknown> | null)?.['clientIntent'];
  return typeof intent === 'string' && intent.length > 0 ? intent : message.content;
}

/**
 * What is said about a memory saved from a chat: false, it is in the user's own words; true, the message it came from
 * holds proof of outside text; nothing, when that cannot be told. `messages` is oldest first.
 */
export function outsideTextOfSave(
  text: string,
  source: ChatMessage | undefined,
  messages: readonly ChatMessage[],
): boolean | undefined {
  if (source === undefined) return undefined;
  const near = [source, previousMessage(messages, source)].filter((row) => row !== undefined);
  const own = near.some((row) => row.role === 'USER' && typedWords(row).includes(text.trim()));
  if (own) return false;
  return near.some((row) => usedOutsideText(withoutMarker(row.metadata))) ? true : undefined;
}

/** The history without agent records, and without the bare marker an earlier answer was stored with. */
function judgedHistory(context: AssembledContext): AssembledContext['threadMessages'] {
  return context.threadMessages
    .filter((message) => message.role !== 'TOOL')
    .map((message) => ({
      ...message,
      metadata: withoutMarker(message.metadata) as ChatMessage['metadata'],
    }));
}

/** True when something in the turn cannot be told apart from the user's own words. */
function cannotTell(context: AssembledContext): boolean {
  return (
    (context.memories ?? []).some((memory) => memory.textOrigin !== MemoryTextOrigin.OWN) ||
    (context.contextPackItems?.length ?? 0) > 0 ||
    (context.crossThread?.selections.length ?? 0) > 0 ||
    context.threadMessages.some(
      (message) => message.role === 'ASSISTANT' && usedOutsideText(message.metadata),
    )
  );
}

/**
 * What is said about a turn a memory may be made from: true, it holds text from outside; false, it is the user's own;
 * nothing, when that cannot be told. Only a memory known to come from outside counts, never a stored answer marker.
 */
export function outsideTextOfTurn(
  context: AssembledContext,
  response: LlmResponse,
  toolRowsOutside: boolean,
): boolean | undefined {
  const judged: AssembledContext = {
    ...context,
    threadMessages: judgedHistory(context),
    memories: (context.memories ?? []).filter(
      (memory) => memory.textOrigin === MemoryTextOrigin.OUTSIDE,
    ),
    contextPackItems: [],
    crossThread: {
      ...context.crossThread,
      selections: [],
    } as AssembledContext['crossThread'],
  };
  if (toolRowsOutside || startsTainted(judged) || taintedByResponse(response)) return true;
  return cannotTell(context) ? undefined : false;
}
