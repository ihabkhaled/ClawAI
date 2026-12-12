import { EventPattern } from '@claw/shared-types';

import { AccountDeletionConsumer } from '../account-deletion.consumer';

describe('Server logs AccountDeletionConsumer', () => {
  it('subscribes to user deletion once and hands the payload to the service', async () => {
    const rabbit = { subscribe: vi.fn().mockResolvedValue(undefined) };
    const accountDeletion = { handle: vi.fn().mockResolvedValue(undefined) };
    const consumer = new AccountDeletionConsumer(rabbit as never, accountDeletion as never);

    await consumer.onModuleInit();
    const callback = rabbit.subscribe.mock.calls[0]?.[1] as (event: unknown) => Promise<void>;
    await callback({ eventId: 'event-1' });

    expect(rabbit.subscribe).toHaveBeenCalledTimes(1);
    expect(rabbit.subscribe).toHaveBeenCalledWith(EventPattern.USER_DELETED, expect.any(Function));
    expect(accountDeletion.handle).toHaveBeenCalledWith({ eventId: 'event-1' });
  });

  it('rethrows failures so RabbitMQ retries, without leaking the cause', async () => {
    const rabbit = { subscribe: vi.fn().mockResolvedValue(undefined) };
    const accountDeletion = {
      handle: vi.fn().mockRejectedValue(new Error('storage failure for user-9')),
    };
    const consumer = new AccountDeletionConsumer(rabbit as never, accountDeletion as never);
    await consumer.onModuleInit();
    const callback = rabbit.subscribe.mock.calls[0]?.[1] as (event: unknown) => Promise<void>;

    await expect(callback({ eventId: 'event-1' })).rejects.toThrow(
      'Account deletion processing failed',
    );
  });
});
