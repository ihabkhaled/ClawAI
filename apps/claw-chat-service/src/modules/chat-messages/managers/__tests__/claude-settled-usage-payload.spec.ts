import { vi } from 'vitest';
import { extractAnthropicUsage } from '@claw/shared-utilities';

import { AccessControlService } from '../../services/access-control.service';
import { ChatExecutionManager } from '../chat-execution.manager';

// What chat-service tells auth-service about a Claude call: auth prices exactly these counts.

describe('the finalize payload of a cached Claude call', () => {
  it('names the provider and model and keeps the fresh, read and written tokens apart', async () => {
    const usage = extractAnthropicUsage({
      usage: {
        input_tokens: 1_000,
        cache_read_input_tokens: 8_000,
        cache_creation_input_tokens: 2_000,
        output_tokens: 500,
      },
    });
    const finalizeQuota = vi.fn();
    const accessControlService = Object.assign(
      Object.create(AccessControlService.prototype) as AccessControlService,
      { adapter: { finalizeQuota } },
    );
    const record = Reflect.get(ChatExecutionManager.prototype, 'recordChokepointUsage') as (
      userId: string,
      response: Record<string, unknown>,
    ) => Promise<void>;

    await record.call({ accessControlService }, 'user-1', {
      provider: 'ANTHROPIC',
      model: 'claude-sonnet-5-5',
      inputTokens: usage.promptTokens,
      outputTokens: usage.completionTokens,
      cachedPromptTokens: usage.cachedPromptTokens,
      cacheCreationPromptTokens: usage.cacheCreationPromptTokens,
    });

    expect(finalizeQuota).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        provider: 'ANTHROPIC',
        model: 'claude-sonnet-5-5',
        inputTokens: 11_000,
        outputTokens: 500,
        cachedTokens: 8_000,
        cacheWriteTokens: 2_000,
      }),
    );
  });
});
