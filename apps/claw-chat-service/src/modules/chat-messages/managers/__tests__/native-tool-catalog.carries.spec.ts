import { afterEach, describe, expect, it, vi } from 'vitest';

import { AppConfig } from '../../../../app/config/app.config';
import { ProviderToolDialect, ToolChoiceMode } from '../../../../common/enums';
import type { ToolDefinitionDto } from '../../dto/runtime-v2.dto';
import { runtimeV2TurnExecutionOptions } from '../../utilities/runtime-v2-native-tools.utility';
import { NativeToolCatalogManager } from '../native-tool-catalog.manager';

/** The prompt leaves tool schemas out only when this says yes, so a wrong yes blinds the model. */
describe('NativeToolCatalogManager.carriesToolsNatively', () => {
  const definitions: ToolDefinitionDto[] = [
    {
      schemaVersion: '2.0',
      name: 'workspace.read',
      version: '1.0.0',
      description: 'Read a file.',
      operations: ['read'],
      riskClasses: ['inspect'],
      targetIds: ['target:workspace'],
      inputSchema: { type: 'object' },
    },
  ];
  const options = runtimeV2TurnExecutionOptions(definitions);
  const manager = new NativeToolCatalogManager();
  const base = {
    CHAT_NATIVE_TOOL_CALLING_ENABLED: true,
    CHAT_TOOL_CATALOG_MAX_BYTES: 262_144,
    ENABLE_ANTHROPIC_NATIVE_PDF: false,
  };
  const withConfig = (change: Partial<typeof base>): void => {
    vi.spyOn(AppConfig, 'get').mockReturnValue({ ...base, ...change } as never);
  };

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('says yes for a provider that is sent the tools', () => {
    withConfig({});
    expect(manager.carriesToolsNatively('ANTHROPIC', 'claude-sonnet-5-5', options)).toBe(true);
    expect(manager.carriesToolsNatively('OPENAI', 'gpt-4o', options)).toBe(true);
  });

  it.each([
    ['native tools are switched off', 'ANTHROPIC', { CHAT_NATIVE_TOOL_CALLING_ENABLED: false }],
    ['the catalog is over its byte budget', 'ANTHROPIC', { CHAT_TOOL_CATALOG_MAX_BYTES: 10 }],
    ['the PDF body shape drops the tools', 'ANTHROPIC', { ENABLE_ANTHROPIC_NATIVE_PDF: true }],
    ['the provider is unknown', 'SOMETHING_UNKNOWN', {}],
  ])('says no when %s', (_name, provider, change) => {
    withConfig(change);
    expect(manager.carriesToolsNatively(provider, 'any-model', options)).toBe(false);
  });

  it.each([
    ['a mistyped call', 'workspace_nothing'],
    ['a good call', 'workspace_read'],
  ])('drops %s when the model was told to call no tool', (_name, name) => {
    withConfig({});
    const raw = [
      { id: 'c1', type: 'function', function: { name, arguments: '{"arguments":{"path":"a"}}' } },
    ];
    expect(
      manager.extractNativeToolCalls(raw, 'OPENAI', ProviderToolDialect.OPENAI, {
        ...options,
        toolChoice: ToolChoiceMode.NONE,
      }),
    ).toEqual([]);
  });

  it('says no for a run with no tools', () => {
    withConfig({});
    expect(manager.carriesToolsNatively('ANTHROPIC', 'm', runtimeV2TurnExecutionOptions([]))).toBe(
      false,
    );
  });
});
