import { type Mock, vi } from 'vitest';

import { MessageRole } from '../../../../generated/prisma';
import { RuntimeV2InputLimitService } from '../../services/runtime-v2-input-limit.service';
import { RuntimeV2LoopManager } from '../runtime-v2-loop.manager';
import { estimateTextTokens } from '@claw/shared-utilities';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      CHAT_NATIVE_TOOL_CALLING_ENABLED: true,
      CHAT_TOOL_CATALOG_MAX_BYTES: 262_144,
      ENABLE_ANTHROPIC_NATIVE_PDF: false,
    }),
  },
}));

const LIMIT = 32_000;
const PINNED = 'message_task';

type Context = {
  systemPrompt: string;
  systemPromptTail?: string;
  threadMessages: { id: string; role: MessageRole; content: string }[];
};

const row = (id: string, chars: number): Context['threadMessages'][number] => ({
  id,
  role: MessageRole.TOOL,
  content: `${id} ${'word '.repeat(Math.ceil(chars / 5))}`,
});

const promptText = (context: Context): string =>
  [context.systemPrompt, ...context.threadMessages.map((m) => m.content), context.systemPromptTail]
    .filter(Boolean)
    .join('\n');

/** A long agent run in a 1M-token window: far past what a 32,000 plan accepts. */
function longRun(tailChars = 60_000): Context {
  return {
    systemPrompt: 'You are the coding agent.',
    systemPromptTail: `The trusted executor returned this redacted tool result: ${'line '.repeat(tailChars / 5)}`,
    threadMessages: [
      row(PINNED, 2_000),
      ...Array.from({ length: 40 }, (_, index) => row(`step_${String(index)}`, 16_000)),
    ],
  };
}

describe('an agent turn is fitted to the plan per-call input limit', () => {
  const binding = {
    ownerId: 'owner_1',
    threadId: 'thread_1',
    messageId: PINNED,
    runId: `run_${'a'.repeat(32)}`,
    generation: `gen_${'b'.repeat(32)}`,
    provider: 'OPENROUTER',
    model: 'deepseek/deepseek-v4.1-flash',
    toolDefinitions: [],
  };
  let limit: Mock;
  let callProvider: Mock;

  const run = async (context: Context): Promise<Context> => {
    const execution = {
      callProvider,
      heldPromptTokens: (_provider: string, ctx: Context) => estimateTextTokens(promptText(ctx)),
    };
    const manager = new RuntimeV2LoopManager(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      execution as never,
      {} as never,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      new RuntimeV2InputLimitService({ agentInputTokenLimit: limit } as never, execution as never),
    );
    await (
      manager as unknown as {
        callRuntimeProvider: (b: unknown, c: unknown, m: string) => Promise<unknown>;
      }
    ).callRuntimeProvider(binding, context, 'MANUAL_MODEL');
    return callProvider.mock.calls[0]?.[2] as Context;
  };

  beforeEach(() => {
    limit = vi.fn().mockResolvedValue(LIMIT);
    callProvider = vi.fn().mockResolvedValue({ content: 'ok' });
  });

  it('sends a prompt within 32,000 tokens, keeping the task and the newest steps', async () => {
    const sent = await run(longRun());

    expect(estimateTextTokens(promptText(sent))).toBeLessThanOrEqual(LIMIT);
    const ids = sent.threadMessages.map((message) => message.id);
    expect(ids[0]).toBe(PINNED);
    expect(ids.at(-1)).toBe('step_39');
    expect(ids).not.toContain('step_0');
    expect(sent.systemPromptTail).toContain('per-request input limit');
  });

  it('shortens a tool result that is too large on its own, and says so', async () => {
    const sent = await run(longRun(400_000));

    expect(estimateTextTokens(promptText(sent))).toBeLessThanOrEqual(LIMIT);
    expect(sent.systemPromptTail).toContain('The trusted executor returned');
    expect(sent.systemPromptTail).toContain('shortened');
  });

  it('leaves a prompt that already fits untouched', async () => {
    const context: Context = { systemPrompt: 'base', threadMessages: [row(PINNED, 100)] };

    expect(await run(context)).toEqual(context);
  });

  it('changes nothing for a user with no limit', async () => {
    limit.mockResolvedValue(null);
    const context = longRun();

    expect((await run(context)).threadMessages).toHaveLength(41);
  });
});
