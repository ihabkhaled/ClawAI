import { describe, expect, it, vi } from 'vitest';

import { PluginInvokeStatus } from '../enums/plugin-invoke-status.enum';
import { PluginNoticeCode } from '../enums/plugin-notice-code.enum';
import { PluginToolLoopManager } from '../managers/plugin-tool-loop.manager';
import type { LlmResponse } from '../types/execution.types';
import type { PluginModelRound, ResolvedPluginTool } from '../types/plugin-tools.types';
import { needsPluginLoop, withoutPluginRefs } from '../utilities/plugin-refs.utility';
import { GIT_INSTALL, turnContext } from './helpers/platform-fixtures.helper';

function tool(name: string, riskLevel: 'READ' | 'WRITE'): ResolvedPluginTool {
  return {
    nativeName: `plugin_github_${name}`,
    installId: GIT_INSTALL,
    pluginSlug: 'github',
    toolName: name,
    title: name,
    description: `The ${name} tool`,
    inputSchema: { type: 'object' },
    riskLevel,
  };
}

function build(tools: ResolvedPluginTool[] = []) {
  const plugins = {
    resolve: vi.fn().mockResolvedValue({
      tools,
      systemBlock: '- github: repos',
      limits: { maxRounds: 3, maxCallsPerTurn: 3, timeoutMs: 1000 },
      notices: [],
    }),
    invoke: vi.fn().mockResolvedValue({
      status: PluginInvokeStatus.OK,
      content: 'ok',
      truncated: false,
      durationMs: 1,
    }),
  };
  const rounds: PluginModelRound[] = [];
  const callModel = vi.fn(async (round: PluginModelRound): Promise<LlmResponse> => {
    rounds.push(round);
    return { content: 'answer', provider: 'p', model: 'm' } as LlmResponse;
  });
  return { plugins, rounds, callModel, loop: new PluginToolLoopManager(plugins as never) };
}

describe('PluginToolLoopManager with platforms chosen from the message', () => {
  it('a declined connect has no tools: the model answers plainly and the answer carries the notice', async () => {
    const { loop, plugins, callModel } = build();
    const notice = { code: PluginNoticeCode.CONNECT_DECLINED, pluginSlug: 'google-calendar' };

    const response = await loop.run({
      context: turnContext({ platformNotices: [notice] }),
      executionOptions: undefined,
      callModel,
    });

    expect(plugins.resolve).not.toHaveBeenCalled();
    expect(callModel).toHaveBeenCalledTimes(1);
    expect(response.pluginNotices).toEqual([notice]);
    // The nested call is a plain one: it must not start a second loop.
    expect(needsPluginLoop(callModel.mock.calls[0]?.[0].context)).toBe(false);
  });

  it('offers a capped list of tools, read-only first, for platforms chosen from the message', async () => {
    const tools = [
      tool('create_issue', 'WRITE'),
      tool('list_issues', 'READ'),
      tool('get_repo', 'READ'),
    ];
    const { loop, rounds, callModel } = build(tools);

    await loop.run({
      context: turnContext({
        pluginRefs: [{ installId: GIT_INSTALL, label: 'GitHub' }],
        platformAuto: true,
      }),
      executionOptions: undefined,
      callModel,
    });

    const offered = rounds[0]?.options.toolCatalog?.map((definition) => definition.name);
    expect(offered).toEqual([
      'plugin_github_list_issues',
      'plugin_github_get_repo',
      'plugin_github_create_issue',
    ]);
  });

  it('keeps the connected notice on the answer next to the calls', async () => {
    const { loop, callModel } = build([tool('list_issues', 'READ')]);
    const notice = { code: PluginNoticeCode.CONNECTED, pluginSlug: 'github' };

    const response = await loop.run({
      context: turnContext({
        pluginRefs: [{ installId: GIT_INSTALL, label: 'GitHub' }],
        platformAuto: true,
        platformNotices: [notice],
      }),
      executionOptions: undefined,
      callModel,
    });

    expect(response.pluginNotices).toContainEqual(notice);
  });

  it('plugin-service down on the way: the model still answers, with the notice and the outage', async () => {
    const { loop, plugins, callModel } = build();
    plugins.resolve.mockRejectedValue(new Error('down'));
    const notice = { code: PluginNoticeCode.CONNECTED, pluginSlug: 'github' };

    const response = await loop.run({
      context: turnContext({
        pluginRefs: [{ installId: GIT_INSTALL, label: 'GitHub' }],
        platformAuto: true,
        platformNotices: [notice],
      }),
      executionOptions: undefined,
      callModel,
    });

    expect(response.pluginNotices?.map((entry) => entry.code)).toEqual([
      PluginNoticeCode.CONNECTED,
      PluginNoticeCode.SERVICE_UNAVAILABLE,
    ]);
  });

  it('the stripped context a tool round re-enters with carries no platform fields', () => {
    const stripped = withoutPluginRefs(
      turnContext({
        pluginRefs: [{ installId: GIT_INSTALL, label: 'GitHub' }],
        platformAuto: true,
        platformNotices: [{ code: PluginNoticeCode.CONNECTED }],
      }),
    );

    expect(needsPluginLoop(stripped)).toBe(false);
    expect(stripped.platformAuto).toBeUndefined();
  });
});
