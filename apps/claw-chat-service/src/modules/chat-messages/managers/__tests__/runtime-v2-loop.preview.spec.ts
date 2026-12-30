import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AppConfig } from '../../../../app/config/app.config';
import type { RuntimeV2BoundInput } from '../../types/runtime-v2-store.types';
import { RuntimeV2LoopManager } from '../runtime-v2-loop.manager';

// What the loop hands the chokepoint: the same context and the same payg call with the preview on or off, plus
// only a display sink when it is on (ADR-337).

const binding = {
  ownerId: 'owner-1',
  threadId: 'thread-1',
  runId: 'run-0001',
  generation: 'generation-1',
  claimId: 'claim-1',
  provider: 'OPENAI',
  model: 'gpt-4o',
  toolDefinitions: [],
  ttlSeconds: 900,
} as unknown as RuntimeV2BoundInput;

const context = { systemPrompt: 'base', threadMessages: [] };
const response = { content: 'ok', provider: 'OPENAI', model: 'gpt-4o', latencyMs: 1 };

async function paidCall(enabled: boolean) {
  const callProvider = vi.fn().mockResolvedValue(response);
  const manager = new RuntimeV2LoopManager(
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    { callProvider } as never,
    {} as never,
    undefined,
    undefined,
    {
      get: (definition: { key: string; default: unknown }) =>
        definition.key === 'chat.agentPreviewEnabled' ? enabled : definition.default,
    } as never,
  );
  await (manager as unknown as { paidCall: (...args: unknown[]) => Promise<unknown> }).paidCall(
    binding,
    context,
    'AUTO',
    { requestId: 'run-0001:turn:1' },
  );
  return callProvider.mock.calls[0] as unknown[];
}

describe('RuntimeV2LoopManager live answer preview', () => {
  beforeEach(() => {
    vi.spyOn(AppConfig, 'get').mockReturnValue({
      CHAT_NATIVE_TOOL_CALLING_ENABLED: true,
      CHAT_TOOL_CATALOG_MAX_BYTES: 262_144,
    } as never);
  });

  it('changes nothing about the call when it is off', async () => {
    const args = await paidCall(false);

    expect(args[2]).not.toHaveProperty('answerPreview');
  });

  it('adds only the display sink when it is on: same model, options and payg call', async () => {
    const off = await paidCall(false);
    const on = await paidCall(true);

    const { answerPreview, ...rest } = on[2] as { answerPreview?: unknown };
    expect(answerPreview).toBeDefined();
    expect(rest).toEqual(off[2]);
    expect([on[0], on[1], ...on.slice(6)]).toEqual([off[0], off[1], ...off.slice(6)]);
  });
});
