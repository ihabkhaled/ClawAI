import type { Logger } from '@nestjs/common';
import type { AnthropicVendorToolPolicy } from '../../types/anthropic-vendor-tools.types';
import type { AssembledContext } from '../../types/context.types';
import type { ExecutionOptions } from '../../types/execution-options.types';
import type { ContextAssemblyManager } from '../context-assembly.manager';
import type { NativeToolCatalogManager } from '../native-tool-catalog.manager';
import type { ProviderRequestParamsManager } from '../provider-request-params.manager';
import { AnthropicRequestBodyManager } from '../anthropic-request-body.manager';

const policy: AnthropicVendorToolPolicy = {
  webSearch: { maxUses: 2 },
  holdTokensPerUse: 1_000,
  maxSources: 3,
};

function manager(): AnthropicRequestBodyManager {
  const contextAssembly = {
    buildChatMessages: vi.fn().mockReturnValue([{ role: 'user', content: 'hi' }]),
    buildPromptString: vi.fn().mockReturnValue('prompt'),
  } as unknown as ContextAssemblyManager;
  const toolCatalogs = {
    resolveNativeToolCatalog: vi.fn().mockReturnValue(undefined),
  } as unknown as NativeToolCatalogManager;
  const params = {
    resolveTemperature: vi.fn().mockReturnValue(undefined),
    resolveEffortForDialect: vi.fn().mockReturnValue(undefined),
    resolveSpeedForLane: vi.fn().mockReturnValue(undefined),
  } as unknown as ProviderRequestParamsManager;
  const logger = { debug: vi.fn(), warn: vi.fn() } as unknown as Logger;
  return new AnthropicRequestBodyManager(logger, contextAssembly, toolCatalogs, params);
}

const context = { toolTurns: [] } as unknown as AssembledContext;

function options(vendor: AnthropicVendorToolPolicy | undefined): ExecutionOptions {
  return {
    anthropicPromptCache: true,
    anthropicVendorTools: vendor,
  } as unknown as ExecutionOptions;
}

describe('AnthropicRequestBodyManager vendor tools', () => {
  it('adds no tool while the policy is absent', () => {
    const body = manager().buildAnthropicMessagesRequestBody(
      'claude-test',
      context,
      undefined,
      options(undefined),
      false,
      true,
    );
    expect(body.tools).toBeUndefined();
  });

  it('adds the search tool with its maximum on the cached native body', () => {
    const body = manager().buildAnthropicMessagesRequestBody(
      'claude-test',
      context,
      undefined,
      options(policy),
      true,
      true,
    );
    expect(body.tools).toEqual([
      {
        type: 'web_search_20260318',
        name: 'web_search',
        max_uses: 2,
        allowed_callers: ['direct'],
      },
    ]);
    expect(body.max_tokens).toBeGreaterThan(0);
  });

  it('adds no tool on the legacy body', () => {
    const body = manager().buildAnthropicMessagesRequestBody(
      'claude-test',
      context,
      undefined,
      options(policy),
      false,
      false,
    );
    expect(body.tools).toBeUndefined();
  });

  it('sizes the hold for the tool definition and the pages the uses can bring in', () => {
    const tokens = manager().cachedToolCatalogTokens('ANTHROPIC', options(policy), context);
    expect(tokens).toBeGreaterThanOrEqual(2 * 1_000);
    expect(manager().cachedToolCatalogTokens('ANTHROPIC', options(undefined), context)).toBe(0);
  });
});
