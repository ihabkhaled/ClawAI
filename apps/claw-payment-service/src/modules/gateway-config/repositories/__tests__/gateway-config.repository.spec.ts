import { vi } from 'vitest';
import { GatewayConfigRepository } from '../gateway-config.repository';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

describe('GatewayConfigRepository', () => {
  it('casts the advisory lock result to a Prisma-supported scalar', async () => {
    const transaction = {
      $queryRaw: vi.fn().mockResolvedValue([{ lock: '' }]),
      seedExecution: {
        findUnique: vi.fn().mockResolvedValue({
          status: 'COMPLETED',
          checksum: 'checksum',
        }),
      },
    };
    const prisma = {
      $transaction: vi.fn(async (callback: (client: typeof transaction) => Promise<unknown>) =>
        callback(transaction),
      ),
    };
    const repository = new GatewayConfigRepository(prismaDouble(prisma));

    await repository.importEnvironmentOnce({
      name: 'gateway-config-environment-bootstrap',
      version: 1,
      checksum: 'checksum',
      configurations: [],
    });

    const [strings, lockId] = transaction.$queryRaw.mock.calls[0] ?? [];
    expect((strings as string[] | undefined)?.join('$1')).toContain(
      'pg_advisory_xact_lock($1)::text',
    );
    expect(lockId).toEqual(expect.any(Number));
  });
});
