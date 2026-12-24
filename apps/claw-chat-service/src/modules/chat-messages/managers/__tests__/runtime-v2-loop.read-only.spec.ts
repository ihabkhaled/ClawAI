import { type Mock, vi } from 'vitest';

import { RUNTIME_V2_READ_ONLY_REFUSED_CODE } from '../../constants/runtime-v2-failure.constants';
import { RuntimeV2LoopManager } from '../runtime-v2-loop.manager';

/**
 * A read-only run never gets a tool invocation that is not a read. Every model tool request, on the first turn, on
 * every continuation and on every repair or correction turn, passes callWithRepair, so that is where it is refused.
 */
function definition(name: string, riskClasses: string[]) {
  return {
    schemaVersion: '2.0',
    name,
    version: '1.0.0',
    description: `The ${name} tool.`,
    operations: ['run'],
    riskClasses,
    targetIds: ['target:workspace'],
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  };
}
const binding = {
  ownerId: 'owner_1',
  threadId: 'thread_1',
  messageId: 'message_1',
  runId: 'run_1',
  provider: 'OLLAMA',
  model: 'minimax-m2.7',
  epochs: { account: 1, workspace: 1, target: 1, policy: 1 },
  toolDefinitions: [
    definition('workspace.read', ['inspect']),
    definition('database.query', ['database-read']),
    definition('workspace.write', ['workspace-write']),
    definition('shell.run', ['process']),
    definition('git.commit', ['git-mutate']),
    definition('web.fetch', ['network']),
    definition('workspace.delete', ['destructive']),
    definition('site.publish', ['publish']),
    definition('api.post', ['external-write']),
    definition('workspace.mixed', ['inspect', 'workspace-write']),
  ],
};
const request = (toolName: string): string =>
  JSON.stringify({
    kind: 'tool',
    toolName,
    toolVersion: '1.0.0',
    operation: 'run',
    arguments: {},
    targetId: 'target:workspace',
  });

function loop(callProvider: Mock, messages: unknown = {}): RuntimeV2LoopManager {
  return new RuntimeV2LoopManager(
    messages as never,
    {} as never,
    {} as never,
    {} as never,
    { callProvider } as never,
    {} as never,
  );
}
type Internals = {
  callWithRepair: (
    bound: unknown,
    context: unknown,
    routingMode: string,
  ) => Promise<{ output: { kind: string; toolName?: string } }>;
  buildFirstTurnContext: (bound: unknown, payload: unknown, thread: unknown) => Promise<unknown>;
};
const run = (manager: RuntimeV2LoopManager, readOnly: boolean) =>
  (manager as unknown as Internals).callWithRepair(
    binding,
    { systemPrompt: 'base', ...(readOnly ? { runReadOnly: true } : {}) },
    'MANUAL_MODEL',
  );

describe('RuntimeV2LoopManager read-only runs', () => {
  it.each(['workspace.read', 'database.query'])('lets a read tool through: %s', async (tool) => {
    const callProvider = vi.fn().mockResolvedValue({ content: request(tool) });

    const result = await run(loop(callProvider), true);

    expect(result.output).toMatchObject({ kind: 'tool', toolName: tool });
    expect(callProvider).toHaveBeenCalledTimes(1);
  });

  it.each([
    'workspace.write',
    'shell.run',
    'git.commit',
    'web.fetch',
    'workspace.delete',
    'site.publish',
    'api.post',
    'workspace.mixed',
  ])('tells the model once and then ends the run with the code: %s', async (tool) => {
    const callProvider = vi.fn().mockResolvedValue({ content: request(tool) });

    await expect(run(loop(callProvider), true)).rejects.toMatchObject({
      code: RUNTIME_V2_READ_ONLY_REFUSED_CODE,
      status: 403,
    });

    // The original turn and exactly one repair turn; no invocation could follow.
    expect(callProvider).toHaveBeenCalledTimes(2);
    const repairContext = callProvider.mock.calls[1]?.[2] as { systemPrompt: string };
    expect(repairContext.systemPrompt).toContain('READ-ONLY');
    expect(repairContext.systemPrompt).toContain(tool);
  });

  it('recovers when the model switches to a read after being told', async () => {
    const callProvider = vi
      .fn()
      .mockResolvedValueOnce({ content: request('workspace.write') })
      .mockResolvedValueOnce({ content: request('workspace.read') });

    const result = await run(loop(callProvider), true);

    expect(result.output).toMatchObject({ kind: 'tool', toolName: 'workspace.read' });
    expect(callProvider).toHaveBeenCalledTimes(2);
  });

  it('lets a final answer through', async () => {
    const callProvider = vi.fn().mockResolvedValue({ content: 'The workspace has three files.' });

    const result = await run(loop(callProvider), true);

    expect(result.output).toMatchObject({ kind: 'final' });
  });

  it('leaves a run that is not read-only unchanged, whatever the tool', async () => {
    for (const tool of ['workspace.write', 'shell.run', 'workspace.delete', 'site.publish']) {
      const callProvider = vi.fn().mockResolvedValue({ content: request(tool) });

      const result = await run(loop(callProvider), false);

      expect(result.output).toMatchObject({ kind: 'tool', toolName: tool });
      expect(callProvider).toHaveBeenCalledTimes(1);
    }
  });

  it('refuses a tool the catalog does not contain, as before, with the ordinary code', async () => {
    const callProvider = vi.fn().mockResolvedValue({ content: request('workspace.unknown') });

    await expect(run(loop(callProvider), true)).rejects.toMatchObject({
      code: 'MODEL_TOOL_REQUEST_UNREPAIRABLE',
    });
  });
});

describe('RuntimeV2LoopManager run carriers on the first turn', () => {
  const build = async (metadata: unknown) => {
    const gateway = { build: vi.fn().mockResolvedValue({ context: { systemPrompt: 'base' } }) };
    const manager = new RuntimeV2LoopManager(
      { findById: vi.fn().mockResolvedValue({ id: 'message_1', metadata }) } as never,
      {} as never,
      {} as never,
      gateway as never,
      {} as never,
      {} as never,
    );
    // The tool catalogue text needs the whole app config; it is not what these cases are about.
    Object.assign(manager, { modelInstruction: () => 'INSTRUCTION' });
    const context = await (manager as unknown as Internals).buildFirstTurnContext(
      binding,
      { routingMode: 'MANUAL_MODEL' },
      {},
    );
    return { gateway, context };
  };

  it('assembles a run without carriers exactly as before: no key asked for, none added', async () => {
    const { gateway, context } = await build({ runtimeV2: {} });

    expect(gateway.build.mock.calls[0]?.[0]).not.toHaveProperty('workspaceContext');
    expect(context).toEqual({ systemPrompt: 'base' });
  });

  it('hands the context to the gateway as data and marks a read-only run', async () => {
    const { gateway, context } = await build({ workspaceContext: 'file a.ts', readOnly: true });

    expect(gateway.build.mock.calls[0]?.[0]).toMatchObject({ workspaceContext: 'file a.ts' });
    expect(context).toEqual({ systemPrompt: 'base', runReadOnly: true });
  });

  it('treats an odd read-only flag as read-only', async () => {
    const { context } = await build({ readOnly: 'yes' });

    expect(context).toEqual({ systemPrompt: 'base', runReadOnly: true });
  });
});
