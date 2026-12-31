import { describe, expect, it, vi } from 'vitest';

import { FILE_GENERATION_PROVIDER } from '../../../../common/constants';
import type { MessageRoutedData } from '../../types/execution.types';
import { ChatMessagesService } from '../chat-messages.service';

/**
 * A file-worded request for a connected platform ("add a file and commit it"): the document maker steps aside and a
 * text model answers. The model the user picked must be that model (live 2026-12-24: it was replaced).
 */
type Step = {
  withoutFileRouting: (
    payload: MessageRoutedData,
    thread: { userId: string } | null,
  ) => Promise<MessageRoutedData>;
};
const THREAD = { userId: 'user-1' };

const WRITER = { provider: 'MIMO', model: 'mimo-v2.6-pro' };
const PICK = { provider: 'DEEPSEEK', model: 'deepseek-v4.1-flash' };

const routed: MessageRoutedData = {
  messageId: 'msg-1',
  threadId: 'thread-1',
  selectedProvider: FILE_GENERATION_PROVIDER,
  selectedModel: 'auto',
  routingMode: 'MANUAL_MODEL',
  timestamp: '2026-12-24T10:00:00.000Z',
};

function step(): { service: Step; fileWriters: ReturnType<typeof vi.fn> } {
  const fileWriters = vi.fn(async () => [WRITER]);
  const service = Object.assign(Object.create(ChatMessagesService.prototype), {
    chatExecutionManager: { fileWriters },
  }) as Step;
  return { service, fileWriters };
}

describe('the model of a turn file work stepped aside from', () => {
  it('is the one the user picked', async () => {
    const { service, fileWriters } = step();
    const out = await service.withoutFileRouting({ ...routed, fileWriter: PICK }, THREAD);
    expect(out).toMatchObject({ selectedProvider: PICK.provider, selectedModel: PICK.model });
    expect(fileWriters).not.toHaveBeenCalled();
  });

  it("is the admin's first chat writer when the user picked none", async () => {
    const { service, fileWriters } = step();
    const out = await service.withoutFileRouting({ ...routed, routingMode: 'AUTO' }, THREAD);
    expect(out).toMatchObject({ selectedProvider: WRITER.provider, selectedModel: WRITER.model });
    expect(fileWriters).toHaveBeenCalledWith('user-1');
  });
});
