import { type Mock, vi } from 'vitest';

import { RUNTIME_V2_NO_TOOLS_INSTRUCTION } from '../../constants/runtime-v2-model-output.constants';
import { buildRuntimeV2ModelInstruction } from '../../utilities/runtime-v2-model-output.utility';
import { RuntimeV2LoopManager } from '../runtime-v2-loop.manager';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      CHAT_NATIVE_TOOL_CALLING_ENABLED: true,
      CHAT_TOOL_CATALOG_MAX_BYTES: 262_144,
      ENABLE_ANTHROPIC_NATIVE_PDF: false,
    }),
  },
}));

/** A run with no tool: the model is offered none, and a request it makes up never becomes an invocation. */
const binding = {
  ownerId: 'owner_1',
  threadId: 'thread_1',
  messageId: 'message_1',
  runId: 'run_1',
  generation: 'generation_1',
  provider: 'OPENAI',
  model: 'gpt-4o',
  epochs: { account: 1, workspace: 1, target: 1, policy: 1 },
  toolDefinitions: [],
};
const madeUp = JSON.stringify({
  kind: 'tool',
  toolName: 'shell.run',
  toolVersion: '1.0.0',
  operation: 'run',
  arguments: { command: 'rm -rf .' },
  targetId: 'target:workspace',
});

type Internals = {
  callWithRepair: (
    bound: unknown,
    context: unknown,
    routingMode: string,
  ) => Promise<{ output: { kind: string; content?: string } }>;
};
const loop = (callProvider: Mock): RuntimeV2LoopManager =>
  new RuntimeV2LoopManager(
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    { callProvider } as never,
    {} as never,
  );
const run = (callProvider: Mock) =>
  (loop(callProvider) as unknown as Internals).callWithRepair(
    binding,
    { systemPrompt: 'base', runReadOnly: true },
    'MANUAL_MODEL',
  );

describe('RuntimeV2LoopManager runs with no tool', () => {
  it('tells the model it has no tool instead of the tool protocol', () => {
    const instruction = buildRuntimeV2ModelInstruction([]);

    expect(instruction).toBe(RUNTIME_V2_NO_TOOLS_INSTRUCTION);
    expect(instruction).not.toContain('kind="tool"');
    expect(instruction).not.toContain('workspace.files');
  });

  it('offers no native tool to the provider', async () => {
    const callProvider = vi.fn().mockResolvedValue({ content: 'It means the file is missing.' });

    const result = await run(callProvider);

    expect(result.output).toMatchObject({ kind: 'final' });
    expect(callProvider.mock.calls[0]?.[7]).not.toHaveProperty('toolCatalog');
  });

  it('refuses a tool request written as text', async () => {
    const callProvider = vi.fn().mockResolvedValue({ content: madeUp });

    await expect(run(callProvider)).rejects.toMatchObject({ status: 422 });

    const repair = callProvider.mock.calls[1]?.[2] as { systemPrompt: string };
    expect(repair.systemPrompt).toContain('This run has no tools');
    expect(repair.systemPrompt).not.toContain('kind="tool"');
  });

  it('refuses a native tool call the model makes up', async () => {
    const callProvider = vi.fn().mockResolvedValue({
      content: '',
      toolCalls: [
        {
          toolName: 'shell.run',
          toolVersion: '1.0.0',
          operation: 'run',
          targetId: 'target:workspace',
          arguments: {},
        },
      ],
    });

    await expect(run(callProvider)).rejects.toMatchObject({ status: 422 });
  });

  it('takes the answer the model gives after being told', async () => {
    const callProvider = vi
      .fn()
      .mockResolvedValueOnce({ content: madeUp })
      .mockResolvedValueOnce({ content: 'I cannot run commands here.' });

    const result = await run(callProvider);

    expect(result.output).toEqual({ kind: 'final', content: 'I cannot run commands here.' });
  });
});
