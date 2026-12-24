import { describe, expect, it, vi } from 'vitest';

import { ProviderFunctionToolsRejectedException } from '../../../common/errors';
import { ChatSurface } from '../../../common/enums/chat-surface.enum';
import { ToolChoiceMode } from '../../../common/enums/tool-choice-mode.enum';
import type { PluginInvokePort } from '../clients/plugin-invoke.port';
import { PluginInvokeStatus } from '../enums/plugin-invoke-status.enum';
import { PluginToolLoopManager } from '../managers/plugin-tool-loop.manager';
import { RuntimeV2ToolLaneService } from '../services/runtime-v2-tool-lane.service';
import type { AssembledContext } from '../types/context.types';
import type { LlmResponse } from '../types/execution.types';
import type {
  PluginInvokeResult,
  PluginModelRound,
  ResolvedPluginTool,
} from '../types/plugin-tools.types';
import type { NormalizedToolCall } from '../types/provider-tool.types';
import { buildPluginMetaPart } from '../utilities/plugin-metadata.utility';
import { newPluginTaint, taintMetaPart } from '../utilities/plugin-taint.utility';

const INSTALL = '11111111-1111-4111-8111-111111111111';
const PROVIDER = 'OPENROUTER';
const MODEL = 'vendor/some-model';

const tool = (name: string, riskLevel: ResolvedPluginTool['riskLevel']): ResolvedPluginTool => ({
  nativeName: `plugin_github_${name}`,
  installId: INSTALL,
  pluginSlug: 'github',
  toolName: name,
  title: name,
  description: name,
  inputSchema: { type: 'object' },
  riskLevel,
});
const READ = tool('get_file', 'READ');
const WRITE = tool('create_file', 'WRITE');

function call(target: ResolvedPluginTool): NormalizedToolCall {
  return {
    callId: `call-${target.toolName}`,
    nativeName: target.nativeName,
    toolName: target.nativeName,
    toolVersion: '1',
    operation: 'call',
    targetId: INSTALL,
    arguments: {},
  };
}

const say = (content: string, toolCalls?: NormalizedToolCall[]): LlmResponse =>
  ({ content, provider: PROVIDER, model: MODEL, toolCalls }) as LlmResponse;

function context(): AssembledContext {
  return {
    userId: 'user-1',
    systemPrompt: 'Be brief.',
    threadMessages: [],
    memories: [],
    contextPackItems: [],
    fileContents: [],
    workspaceCitations: [],
    platformSurface: ChatSurface.CHAT,
    pluginRefs: [{ installId: INSTALL, label: 'GitHub' }],
    pluginTaint: newPluginTaint(),
  } as unknown as AssembledContext;
}

function harness(
  rounds: (LlmResponse | Error)[],
  options: {
    supportsTools?: boolean;
    result?: PluginInvokeResult;
    stop?: AbortSignal;
    refusedBefore?: boolean;
  } = {},
) {
  const seen: PluginModelRound[] = [];
  const port: PluginInvokePort = {
    resolve: vi.fn(async () => ({
      tools: [READ, WRITE],
      systemBlock: 'Platform tools.',
      limits: { maxRounds: 3, maxCallsPerTurn: 6, timeoutMs: 1000 },
      notices: [],
    })),
    invoke: vi.fn(
      async () =>
        options.result ?? {
          status: PluginInvokeStatus.OK,
          content: 'done',
          truncated: false,
          durationMs: 1,
        },
    ),
  };
  const lane = new RuntimeV2ToolLaneService({
    resolveSupportsTools: vi.fn(async () => options.supportsTools ?? true),
  } as never);
  if (options.refusedBefore === true) lane.recordRefusal(PROVIDER, MODEL);
  const recordRefusal = vi.spyOn(lane, 'recordRefusal');
  const manager = new PluginToolLoopManager(port, undefined, undefined, undefined, undefined, lane);
  const queue = [...rounds];
  const callModel = vi.fn(async (round: PluginModelRound) => {
    seen.push(round);
    const next = queue.shift();
    if (next === undefined) throw new Error('model called more often than the test expects');
    if (next instanceof Error) throw next;
    return next;
  });
  const turn = { ...context(), ...(options.stop ? { userStopSignal: options.stop } : {}) };
  const run = () =>
    manager.run({
      context: turn,
      executionOptions: undefined,
      provider: PROVIDER,
      model: MODEL,
      callModel,
    });
  return { run, seen, turn, recordRefusal, port };
}

describe('platform tools for a gateway model (OpenRouter)', () => {
  it('offers the tools natively when the catalog row proves the model takes them', async () => {
    const { run, seen } = harness([say('hello')]);
    await run();
    expect(seen[0]?.options.nativeToolsProven).toBe(true);
    expect(seen[0]?.options.toolCatalog).toHaveLength(2);
  });

  it('claims nothing for a model the catalog does not prove', async () => {
    const { run, seen } = harness([say('hello')], { supportsTools: false });
    await run();
    expect(seen[0]?.options.nativeToolsProven).toBeUndefined();
  });

  it('records a vendor refusal and asks once more without native tools, on a new hold', async () => {
    const refused = new ProviderFunctionToolsRejectedException('refused', 'X');
    const { run, seen, recordRefusal } = harness([refused, say('no tools here')]);
    const out = await run();
    expect(recordRefusal).toHaveBeenCalledWith(PROVIDER, MODEL);
    expect(seen.map((round) => round.round)).toEqual([0, 1]);
    expect(seen[1]?.options.nativeToolsOff).toBe(true);
    expect(out.content).toBe('no tools here');
  });

  it('throws a second refusal instead of looping', async () => {
    const refused = new ProviderFunctionToolsRejectedException('refused', 'X');
    const { run, seen } = harness([refused, refused]);
    await expect(run()).rejects.toBe(refused);
    expect(seen).toHaveLength(2);
  });
});

describe('a platform turn says whether any change ran', () => {
  const denied: PluginInvokeResult = {
    status: PluginInvokeStatus.BLOCKED,
    truncated: false,
    durationMs: 0,
    errorCode: 'PLUGIN_CONSENT_DENIED',
  };
  const lost: PluginInvokeResult = {
    status: PluginInvokeStatus.ERROR,
    truncated: false,
    durationMs: 0,
    errorCode: 'PLUGIN_TOOL_TIMED_OUT',
  };

  it('marks an answer that ran no tool at all, whatever it claims', async () => {
    const { run, turn } = harness([say('I committed it, see abc123.')]);
    const out = await run();
    expect(buildPluginMetaPart(out)).toMatchObject({ platformNoChange: true });
    expect(taintMetaPart(turn)).toMatchObject({ platformNoChange: true });
  });

  it.each([
    ['only a read ran', READ, undefined],
    ['the change was refused', WRITE, denied],
  ])('marks it when %s', async (_name, target, result) => {
    const { run } = harness([say('', [call(target)]), say('ok')], result ? { result } : {});
    expect((await run()).platformNoChange).toBe(true);
  });

  it.each([
    ['ran', undefined],
    ['may have run (result not known)', lost],
  ])('does not mark it when a change %s', async (_name, result) => {
    const { run, turn } = harness([say('', [call(WRITE)]), say('ok')], result ? { result } : {});
    const out = await run();
    expect(out.platformNoChange).toBeUndefined();
    expect(buildPluginMetaPart(out)).not.toHaveProperty('platformNoChange');
    expect(taintMetaPart(turn)).not.toHaveProperty('platformNoChange');
  });

  it('tells the model to report a change only from a result of this turn', async () => {
    const { run, seen } = harness([say('hello')]);
    await run();
    expect(seen[0]?.context.systemPrompt).toContain('only when a tool result in this turn');
  });
});

describe('a model that answers nothing after its tool results', () => {
  it('is asked once more for the answer, with tools switched off', async () => {
    const { run, seen } = harness([say('', [call(READ)]), say(''), say('The file says hi.')]);
    const out = await run();
    expect(out.content).toBe('The file says hi.');
    expect(seen.map((round) => round.round)).toEqual([0, 1, 2]);
    expect(seen[2]?.options.toolChoice).toBe(ToolChoiceMode.NONE);
    expect(out.pluginCalls).toHaveLength(1);
  });

  it('is asked only once', async () => {
    const { run, seen } = harness([say('', [call(READ)]), say(''), say('')]);
    expect((await run()).content).toBe('');
    expect(seen).toHaveLength(3);
  });

  it('is not asked again when no tool ran', async () => {
    const { run, seen } = harness([say('')]);
    await run();
    expect(seen).toHaveLength(1);
  });
});

describe('asking the model again never repeats a change', () => {
  it('runs the change once when the second ask answers with the same call', async () => {
    const { run, port } = harness([say('', [call(WRITE)]), say(''), say('done', [call(WRITE)])]);
    const out = await run();
    expect(port.invoke).toHaveBeenCalledTimes(1);
    expect(out.toolCalls).toBeUndefined();
  });

  it('runs the change once when the vendor refuses the tools after it', async () => {
    const refused = new ProviderFunctionToolsRejectedException('refused', 'X');
    const { run, port, seen } = harness([say('', [call(WRITE)]), refused, say('saved')]);
    expect((await run()).content).toBe('saved');
    expect(port.invoke).toHaveBeenCalledTimes(1);
    expect(seen[2]?.options.nativeToolsOff).toBe(true);
    expect(seen[2]?.context.toolTurns).toHaveLength(1);
  });

  it('does not pay for a second ask after the user pressed Stop', async () => {
    const stop = new AbortController();
    const { run, seen } = harness([say('', [call(READ)]), say('')], { stop: stop.signal });
    stop.abort('user-stop');
    await run();
    expect(seen).toHaveLength(2);
  });

  it('says there were no tools for a model the vendor already refused', async () => {
    const { run, seen } = harness([say('plain')], { refusedBefore: true });
    const out = await run();
    expect(seen[0]?.options.nativeToolsOff).toBe(true);
    expect(out.pluginNotices).toContainEqual({ code: 'PLUGIN_NO_TOOLS' });
  });
});
