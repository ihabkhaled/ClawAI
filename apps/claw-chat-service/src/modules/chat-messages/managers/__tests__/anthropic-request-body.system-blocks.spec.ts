import type { Logger } from '@nestjs/common';
import type { AssembledContext } from '../../types/context.types';
import type { ExecutionOptions } from '../../types/execution-options.types';
import type { AnthropicMessagesRequest } from '../../types/execution.types';
import type { ContextAssemblyManager } from '../context-assembly.manager';
import type { NativeToolCatalogManager } from '../native-tool-catalog.manager';
import type { ProviderRequestParamsManager } from '../provider-request-params.manager';
import { AnthropicRequestBodyManager } from '../anthropic-request-body.manager';

type Chat = { role: string; content: string };

const system = (text: string): Chat => ({ role: 'system', content: text });
const user: Chat = { role: 'user', content: 'hello' };

function build(
  promptCache: boolean,
  chats: Chat[],
  manager?: AnthropicRequestBodyManager,
): AnthropicMessagesRequest {
  const buildChatMessages = vi.fn().mockReturnValue(chats);
  const buildPromptString = vi.fn().mockReturnValue('prompt');
  const contextAssembly = {
    buildChatMessages,
    buildPromptString,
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
  const target =
    manager ?? new AnthropicRequestBodyManager(logger, contextAssembly, toolCatalogs, params);
  const options = { anthropicPromptCache: promptCache } as unknown as ExecutionOptions;
  const context = { toolTurns: [] } as unknown as AssembledContext;
  return target.buildAnthropicMessagesRequestBody(
    'claude-test',
    context,
    undefined,
    options,
    false,
    promptCache,
  );
}

function blocksOf(body: AnthropicMessagesRequest): Array<{ text: string }> {
  if (!Array.isArray(body.system)) {
    throw new Error('expected system to be an array of blocks');
  }
  return body.system;
}

describe('AnthropicRequestBodyManager system blocks', () => {
  it('emits one block per system part, marking only the first and last', () => {
    const body = build(true, [system('A'), system('B'), system('C'), user]);
    const blocks = blocksOf(body);
    expect(blocks.map((block) => block.text)).toEqual(['A', 'B', 'C']);
    expect(blocks[0]).toHaveProperty('cache_control');
    expect(blocks[1]).not.toHaveProperty('cache_control');
    expect(blocks[2]).toHaveProperty('cache_control');
  });

  it('emits a single marked block for one system part', () => {
    const blocks = blocksOf(build(true, [system('A'), user]));
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toHaveProperty('cache_control');
    expect(blocks[0]?.text).toBe('A');
  });

  it('joins the parts with a newline into one string when the cache is off', () => {
    const body = build(false, [system('A'), system('B'), system('C'), user]);
    expect(body.system).toBe('A\nB\nC');
  });

  it('keeps the first step texts as the exact start of the second step', () => {
    const first = blocksOf(build(true, [system('A'), system('B'), system('C'), user]));
    const second = blocksOf(
      build(true, [system('A'), system('B'), system('C'), system('D'), system('E'), user]),
    );
    const firstTexts = first.map((block) => block.text);
    const secondTexts = second.map((block) => block.text);
    expect(secondTexts).toHaveLength(firstTexts.length + 2);
    expect(secondTexts.slice(0, firstTexts.length)).toEqual(firstTexts);
  });
});
