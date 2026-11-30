import { type Mock } from 'vitest';
import { ClientSurface } from '@claw/shared-types';
import { type RedisService } from '../../../../infrastructure/redis/redis.service';
import { type UsersRepository } from '../../../users/repositories/users.repository';
import { UserPresenceService } from '../user-presence.service';

describe('UserPresenceService.touch', () => {
  const NOW = new Date('2026-10-31T12:00:00.000Z');
  const MINUTE_AGO = new Date(NOW.getTime() - 60_000);
  let set: Mock;
  let touchClientPresence: Mock;
  let touchLastSeen: Mock;
  let service: UserPresenceService;

  beforeEach(() => {
    set = vi.fn().mockResolvedValue('OK');
    touchClientPresence = vi.fn().mockResolvedValue(1);
    touchLastSeen = vi.fn().mockResolvedValue(1);
    service = new UserPresenceService(
      { getClient: () => ({ set }) } as unknown as RedisService,
      { touchClientPresence, touchLastSeen } as unknown as UsersRepository,
    );
  });

  it('claims a 60 second key per user AND client, writes the pair, then the overall latest', async () => {
    await expect(service.touch('u1', ClientSurface.VSCODE, NOW)).resolves.toBe(true);
    expect(set).toHaveBeenCalledWith('auth:presence-touch:u1:VSCODE', '1', 'EX', 60, 'NX');
    expect(touchClientPresence).toHaveBeenCalledWith('u1', ClientSurface.VSCODE, NOW, MINUTE_AGO);
    // users.lastSeenAt is the latest of every client: it moves forward on every pair write.
    expect(touchLastSeen).toHaveBeenCalledWith('u1', NOW, NOW);
  });

  it('throttles each client on its own key, so one client never hides another', async () => {
    await service.touch('u1', ClientSurface.WEB, NOW);
    await service.touch('u1', ClientSurface.CLI, NOW);
    expect(set.mock.calls.map((call) => call[0])).toEqual([
      'auth:presence-touch:u1:WEB',
      'auth:presence-touch:u1:CLI',
    ]);
    expect(touchClientPresence).toHaveBeenCalledTimes(2);
  });

  it('records a client that did not say as UNKNOWN, never WEB', async () => {
    await service.touch('u1', undefined, NOW);
    expect(touchClientPresence).toHaveBeenCalledWith('u1', ClientSurface.UNKNOWN, NOW, MINUTE_AGO);
  });

  it('does not touch the database when the key is already claimed (at most once per 60 s)', async () => {
    set.mockResolvedValue(null);
    await expect(service.touch('u1', ClientSurface.WEB, NOW)).resolves.toBe(false);
    expect(touchClientPresence).not.toHaveBeenCalled();
    expect(touchLastSeen).not.toHaveBeenCalled();
  });

  it('falls back to the SQL-guarded write when Redis is down', async () => {
    set.mockRejectedValue(new Error('redis down'));
    await expect(service.touch('u1', ClientSurface.WEB, NOW)).resolves.toBe(true);
    expect(touchClientPresence).toHaveBeenCalledTimes(1);
  });

  it('reports false and leaves the user row alone when the pair is fresh', async () => {
    touchClientPresence.mockResolvedValue(0);
    await expect(service.touch('u1', ClientSurface.WEB, NOW)).resolves.toBe(false);
    expect(touchLastSeen).not.toHaveBeenCalled();
  });

  it('never throws, even when both Redis and the database fail', async () => {
    set.mockRejectedValue(new Error('redis down'));
    touchClientPresence.mockRejectedValue(new Error('db down'));
    await expect(service.touch('u1', ClientSurface.WEB, NOW)).resolves.toBe(false);
  });
});
