// Stop pressed while the message is still being read: no run exists yet, and none may start after it.

import { vi } from 'vitest';

import { MessageRole } from '../../../../generated/prisma';
import { StreamControlService } from '../stream-control.service';

describe('Stop before the answer has started', () => {
  const press = async (
    isRunning: boolean,
    last: MessageRole | null,
  ): Promise<ReturnType<typeof vi.fn>> => {
    const carryStop = vi.fn();
    const service = new StreamControlService(
      { findById: async () => ({ id: 't', userId: 'u' }) } as never,
      { cancel: async () => isRunning, carryStop } as never,
      { findRecentByThreadId: async () => (last === null ? [] : [{ role: last }]) } as never,
    );
    await service.cancelStream('t', 'u');
    return carryStop;
  };

  it('stops the answer that would follow the unanswered message', async () => {
    expect(await press(false, MessageRole.USER)).toHaveBeenCalledWith('t');
  });

  it.each([
    [true, MessageRole.USER],
    [false, MessageRole.ASSISTANT],
    [false, null],
  ])('leaves the next message alone (running %s, last %s)', async (isRunning, last) => {
    expect(await press(isRunning, last)).not.toHaveBeenCalled();
  });
});
