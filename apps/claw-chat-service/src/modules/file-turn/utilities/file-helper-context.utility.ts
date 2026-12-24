import { type ChatMessage, MessageRole } from '../../../generated/prisma';
import type { AssembledContext } from '../../chat-messages/types/context.types';
import {
  disabledCrossThreadResult,
  emptyConversationManifest,
  fallbackModelTokenBudget,
} from '../../chat-messages/utilities/assembled-context.utility';

/** A call that carries one instruction and nothing of the chat: no history, memory or file. */
export function promptOnlyContext(
  userId: string,
  latest: ChatMessage,
  prompt: string,
): AssembledContext {
  const budget = fallbackModelTokenBudget();
  return {
    userId,
    systemPrompt: null,
    threadMessages: [{ ...latest, role: MessageRole.USER, content: prompt, metadata: null }],
    memories: [],
    contextPackItems: [],
    fileContents: [],
    workspaceCitations: [],
    researchEvidence: [],
    researchRunId: null,
    researchWarnings: [],
    researchRequested: false,
    researchToolsUsed: [],
    tokenBudget: budget.availableInputTokens,
    modelBudget: budget,
    conversationManifest: emptyConversationManifest(budget),
    crossThread: disabledCrossThreadResult(),
    mediaToolsHandled: true,
  };
}
