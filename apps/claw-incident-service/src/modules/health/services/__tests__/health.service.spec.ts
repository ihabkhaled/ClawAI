import { HealthCheckStatus } from '@claw/shared-types';

import { HealthService } from '../health.service';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

function create(database: 'up' | 'down', redis: 'up' | 'down'): HealthService {
  const answer = (state: 'up' | 'down'): unknown =>
    state === 'up'
      ? vi.fn().mockResolvedValue(undefined)
      : vi.fn().mockRejectedValue(new Error('unavailable'));
  return new HealthService(prismaDouble({ $queryRaw: answer(database) }), {
    ping: answer(redis),
  } as never);
}

describe('HealthService', () => {
  it.each([
    ['up', 'up', HealthCheckStatus.OK],
    ['up', 'down', HealthCheckStatus.DEGRADED],
    ['down', 'up', HealthCheckStatus.DOWN],
    ['down', 'down', HealthCheckStatus.DOWN],
  ] as const)('database %s and redis %s is %s', async (database, redis, status) => {
    await expect(create(database, redis).check()).resolves.toMatchObject({
      status,
      database,
      redis,
      service: 'incident-service',
    });
  });
});
