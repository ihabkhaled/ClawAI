import { STREAM_KEY_PREFIX } from '../../../../common/constants/stream.constants';
import { AccountDeletionCacheRepository } from '../account-deletion-cache.repository';

function build() {
  const redis = {
    del: vi.fn().mockResolvedValue(undefined),
    delMany: vi.fn().mockResolvedValue(0),
    scan: vi.fn().mockResolvedValue({ cursor: '0', keys: [] }),
  };
  const revocations = { revokeDevice: vi.fn().mockResolvedValue(undefined) };
  return {
    redis,
    revocations,
    repository: new AccountDeletionCacheRepository(redis as never, revocations as never),
  };
}

describe('AccountDeletionCacheRepository', () => {
  it('clears only the inbox key of the user', async () => {
    const { redis, repository } = build();

    await repository.clearInbox('user-1');

    expect(redis.del).toHaveBeenCalledWith('agent:channel:inbox:user-1');
  });

  it('forgets the output and cancel keys of exactly the given commands', async () => {
    const { redis, repository } = build();

    await repository.forgetCommandStreams(['c1', 'c2']);

    expect(redis.delMany).toHaveBeenCalledWith([
      `${STREAM_KEY_PREFIX}c1:chunks`,
      `${STREAM_KEY_PREFIX}c1:cancel`,
      `${STREAM_KEY_PREFIX}c2:chunks`,
      `${STREAM_KEY_PREFIX}c2:cancel`,
    ]);
  });

  it('scans one page of remote-trigger keys with the user id glob-escaped and deletes it', async () => {
    const { redis, repository } = build();
    redis.scan.mockResolvedValueOnce({ cursor: '9', keys: ['k1', 'k2'] });
    redis.delMany.mockResolvedValueOnce(2);

    const sweep = await repository.forgetRemoteTriggerKeysPage('us*er', '0');

    expect(redis.scan).toHaveBeenCalledWith('0', 'agent:remote-trigger:us\\*er:*', 200);
    expect(redis.delMany).toHaveBeenCalledWith(['k1', 'k2']);
    expect(sweep).toEqual({ cursor: '9', removed: 2 });
  });

  it('marks each removed device revoked so its tokens stop at once', async () => {
    const { revocations, repository } = build();

    await repository.revokeDevices(['d1', 'd2']);

    expect(revocations.revokeDevice).toHaveBeenCalledWith('d1', 'account_deleted');
    expect(revocations.revokeDevice).toHaveBeenCalledWith('d2', 'account_deleted');
  });

  it('propagates a Redis failure so the broker retries', async () => {
    const { redis, repository } = build();
    redis.del.mockRejectedValue(new Error('redis down'));

    await expect(repository.clearInbox('user-1')).rejects.toThrow('redis down');
  });
});
