import { vi } from 'vitest';
// Prod 2026-12-14: a voice-note-only turn is stored with empty content. Replayed as
// history it reached Anthropic as an empty user message and every later turn of the
// thread failed with "messages.N: user messages must have non-empty content" on
// Sonnet, Fable and Haiku alike. No provider may ever receive an empty history turn.
import { ContextAssemblyManager } from '../context-assembly.manager';
import { EARLIER_ATTACHMENT_ONLY_TURN_NOTE } from '../../constants/attachment-only-turn.constants';
import { type ChatMessage } from '../../../../generated/prisma';
import { type AssembledContext } from '../../types/context.types';

const row = (id: string, role: string, content: string): ChatMessage =>
  ({ id, threadId: 't1', role, content, metadata: null }) as ChatMessage;

const contextWith = (messages: ChatMessage[]): AssembledContext =>
  ({
    userId: 'u1',
    systemPrompt: null,
    threadMessages: messages,
    memories: [],
    contextPackItems: [],
    fileContents: [],
    workspaceCitations: [],
    researchEvidence: [],
    researchRunId: null,
    researchWarnings: [],
    researchRequested: false,
    researchToolsUsed: [],
    tokenBudget: 100_000,
    modelBudget: {} as never,
    conversationManifest: {} as never,
    crossThread: { selections: [] } as never,
  }) as AssembledContext;

describe('ContextAssemblyManager empty history turns', () => {
  const manager = new ContextAssemblyManager(
    { select: vi.fn() } as never,
    { retrieve: vi.fn() } as never,
    { needsWeb: vi.fn() } as never,
    { hasResearchAccess: vi.fn() } as never,
  );
  const history = [
    row('m1', 'USER', ''),
    row('m2', 'ASSISTANT', 'It is sunny.'),
    row('m3', 'USER', '   '),
    row('m4', 'ASSISTANT', ''),
    row('m5', 'USER', 'Free buds 6 pro'),
  ];

  it.each([
    ['chat', (context: AssembledContext) => manager.buildChatMessages(context)],
    ['gemini', (context: AssembledContext) => manager.buildGeminiChatMessages(context)],
  ])('never sends an empty message in the %s history', (_name, build) => {
    const messages = build(contextWith(history));
    for (const message of messages) {
      const text = typeof message.content === 'string' ? message.content : 'parts';
      expect(text.trim().length).toBeGreaterThan(0);
    }
    expect(messages.filter((m) => m.content === EARLIER_ATTACHMENT_ONLY_TURN_NOTE)).toHaveLength(2);
    expect(messages.some((m) => m.role === 'assistant' && m.content === '')).toBe(false);
  });
});
