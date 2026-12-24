import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AppConfig } from '../../../../app/config/app.config';
import { BusinessException } from '../../../../common/errors';
import { RuntimeV2ToolLaneService } from '../../services/runtime-v2-tool-lane.service';
import type { ExecutionOptions } from '../../types/execution-options.types';
import { toProviderHttpFailure } from '../../utilities/provider-http-failure.utility';
import {
  buildRuntimeV2ModelInstruction,
  parseRuntimeV2ModelOutput,
} from '../../utilities/runtime-v2-model-output.utility';
import { NativeToolCatalogManager } from '../native-tool-catalog.manager';
import { RuntimeV2LoopManager } from '../runtime-v2-loop.manager';

const definition = {
  schemaVersion: '2.0' as const,
  name: 'workspace.files',
  version: '2.0.0',
  description: 'Bounded workspace discovery.',
  operations: ['list'],
  riskClasses: ['inspect' as const],
  targetIds: ['target:workspace'],
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
};
const binding = {
  ownerId: 'owner_1',
  threadId: 'thread_1',
  messageId: 'message_1',
  runId: 'run_1',
  provider: 'OPENROUTER',
  model: 'deepseek/deepseek-v4.1-flash',
  epochs: { account: 1, workspace: 1, target: 1, policy: 1 },
  toolDefinitions: [definition],
};
const shortPrompt = `base\n\n${buildRuntimeV2ModelInstruction([definition], true)}`;
const fullList = buildRuntimeV2ModelInstruction([definition]);
const refusal = (): BusinessException =>
  toProviderHttpFailure({
    status: 404,
    body: { error: { message: 'No endpoints found that support tool use.' } },
    failureCode: 'PROVIDER_REQUEST_FAILED',
    fallbackMessage: 'The provider refused the request.',
  });

type Call = { prompt: string; options: ExecutionOptions; requestId: string };

function setup(proven: boolean, replies: readonly (Error | string)[]) {
  const calls: Call[] = [];
  const queue = [...replies];
  const callProvider = vi.fn(async (...args: unknown[]) => {
    calls.push({
      prompt: (args[2] as { systemPrompt: string }).systemPrompt,
      options: args[7] as ExecutionOptions,
      requestId: (args[9] as { requestId: string }).requestId,
    });
    const next = queue.shift();
    if (next instanceof Error) throw next;
    return { content: next ?? 'Done.', provider: 'OPENROUTER', model: binding.model };
  });
  const lane = new RuntimeV2ToolLaneService({
    resolveSupportsTools: vi.fn().mockResolvedValue(proven),
  } as never);
  const loop = new RuntimeV2LoopManager(
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    { callProvider } as never,
    {} as never,
    undefined,
    undefined,
    undefined,
    undefined,
    lane,
  );
  const run = async (): Promise<{ output: { kind: string } }> =>
    (
      loop as unknown as {
        callWithRepair: (
          b: unknown,
          c: unknown,
          m: string,
        ) => Promise<{ output: { kind: string } }>;
      }
    ).callWithRepair(binding, { systemPrompt: shortPrompt }, 'MANUAL_MODEL');
  const carries = (call: Call): boolean =>
    new NativeToolCatalogManager().carriesToolsNatively(
      binding.provider,
      binding.model,
      call.options,
    );
  return { calls, run, carries };
}

describe('RuntimeV2LoopManager: how the tools reach the model', () => {
  beforeEach(() => {
    vi.spyOn(AppConfig, 'get').mockReturnValue({
      CHAT_NATIVE_TOOL_CALLING_ENABLED: true,
      CHAT_TOOL_CATALOG_MAX_BYTES: 262_144,
      ENABLE_ANTHROPIC_NATIVE_PDF: false,
    } as never);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sends them natively to a gateway model whose catalog row proves tool support', async () => {
    const { calls, run, carries } = setup(true, ['Done.']);
    await run();
    expect(calls).toHaveLength(1);
    expect(calls.map(carries)).toEqual([true]);
    expect(calls[0]?.prompt).toBe(shortPrompt);
  });

  it('writes them in full in the prompt for a model without proven support', async () => {
    const { calls, run, carries } = setup(false, ['Done.']);
    await run();
    expect(calls.map(carries)).toEqual([false]);
    expect(calls[0]?.prompt).toContain(fullList);
  });

  it('asks once more with the full list and a new hold when the vendor refuses tools, and remembers it', async () => {
    const { calls, run, carries } = setup(true, [refusal(), 'Done.', 'Done.']);
    expect((await run()).output.kind).toBe('final');
    expect(calls.map(carries)).toEqual([true, false]);
    expect(calls[1]?.prompt).toContain(fullList);
    expect(calls[1]?.requestId).not.toBe(calls[0]?.requestId);
    await run();
    expect(calls).toHaveLength(3);
    expect(calls.map(carries)).toEqual([true, false, false]);
  });

  it('never loops: a second refusal ends the turn', async () => {
    const { calls, run } = setup(true, [refusal(), refusal(), 'Done.']);
    await expect(run()).rejects.toBeInstanceOf(BusinessException);
    expect(calls).toHaveLength(2);
  });

  it('leaves every other failure alone', async () => {
    const { calls, run } = setup(true, [new Error('socket closed')]);
    await expect(run()).rejects.toThrow('socket closed');
    expect(calls).toHaveLength(1);
  });

  it.each([
    '<｜DSML｜tool_calls><｜DSML｜invoke name="workspace.files">',
    ']<]minimax[>[ workspace.files',
  ])('asks for a correction when vendor markup is the answer: %s', async (markup) => {
    const { calls, run } = setup(true, [markup, 'Done.']);
    expect((await run()).output.kind).toBe('final');
    expect(calls).toHaveLength(2);
  });

  it.each([
    'The file holds `<｜DSML｜tool_calls>` on line 3.',
    'It prints:\n```\n]<]minimax[>[\n```\nThat is all.',
  ])('keeps an answer that only quotes the markup: %s', (answer) => {
    expect(parseRuntimeV2ModelOutput(answer, [definition])).toEqual({
      kind: 'final',
      content: answer,
    });
  });
});
