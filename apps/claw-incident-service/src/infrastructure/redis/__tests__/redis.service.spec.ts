import { RedisService } from '../redis.service';

const create = (client: Record<string, unknown>): RedisService => new RedisService(client as never);

describe('RedisService', () => {
  it('claims a key once', async () => {
    const set = vi.fn().mockResolvedValueOnce('OK').mockResolvedValueOnce(null);
    const redis = create({ set });

    await expect(redis.setNxEx('k', 'v', 60)).resolves.toBe(true);
    await expect(redis.setNxEx('k', 'v', 60)).resolves.toBe(false);
    expect(set).toHaveBeenCalledWith('k', 'v', 'EX', 60, 'NX');
  });

  it('passes keys and arguments to a script and returns the reply unread', async () => {
    const evalCall = vi.fn().mockResolvedValue('garbage');

    await expect(
      create({ eval: evalCall }).evalScript('return 1', ['a', 'b'], ['9']),
    ).resolves.toBe('garbage');
    expect(evalCall).toHaveBeenCalledWith('return 1', 2, 'a', 'b', '9');
  });

  it('never hides a failure', async () => {
    const down = vi.fn().mockRejectedValue(new Error('down'));
    const redis = create({ set: down, get: down, getdel: down, eval: down, ping: down });

    await expect(redis.setNxEx('k', 'v', 1)).rejects.toThrow('down');
    await expect(redis.get('k')).rejects.toThrow('down');
    await expect(redis.getDel('k')).rejects.toThrow('down');
    await expect(redis.evalScript('s', [], [])).rejects.toThrow('down');
    await expect(redis.ping()).rejects.toThrow('down');
  });
});
