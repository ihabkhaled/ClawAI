/// <reference types="vitest/globals" />
import { createRequire } from 'node:module';

import { prismaDouble } from '../../../src/infrastructure/database/prisma/__tests__/support/prisma-double.helper';

const require = createRequire(import.meta.url);
const seeder = require('../highlight-policy.seeder.cjs') as {
  run: (prisma: unknown) => Promise<{ inserted: boolean; reason: string }>;
  DEFAULT_POLICY_CONFIG: Record<string, unknown>;
  SEED_NOTE: string;
};

describe('highlight policy seeder', () => {
  it('inserts the active version 1 when the table is empty', async () => {
    const prisma = {
      highlightPolicyVersion: { count: vi.fn().mockResolvedValue(0), create: vi.fn() },
    };

    await expect(seeder.run(prismaDouble(prisma))).resolves.toMatchObject({ inserted: true });
    expect(prisma.highlightPolicyVersion.create).toHaveBeenCalledWith({
      data: {
        version: 1,
        activeKey: 'active',
        config: seeder.DEFAULT_POLICY_CONFIG,
        note: seeder.SEED_NOTE,
      },
    });
  });

  it('never touches a table that has any version (an administrator choice stays)', async () => {
    const prisma = {
      highlightPolicyVersion: { count: vi.fn().mockResolvedValue(3), create: vi.fn() },
    };

    await expect(seeder.run(prismaDouble(prisma))).resolves.toMatchObject({ inserted: false });
    expect(prisma.highlightPolicyVersion.create).not.toHaveBeenCalled();
  });

  it('runs twice without a duplicate: the second run sees the row and inserts nothing', async () => {
    const rows: unknown[] = [];
    const prisma = {
      highlightPolicyVersion: {
        count: vi.fn(async () => rows.length),
        create: vi.fn(async ({ data }: { data: unknown }) => rows.push(data)),
      },
    };

    await seeder.run(prismaDouble(prisma));
    await seeder.run(prismaDouble(prisma));

    expect(rows).toHaveLength(1);
  });

  it('treats a unique violation from a racing replica as already seeded', async () => {
    const prisma = {
      highlightPolicyVersion: {
        count: vi.fn().mockResolvedValue(0),
        create: vi
          .fn()
          .mockRejectedValue(Object.assign(new Error('unique'), { sqlState: '23505' })),
      },
    };

    await expect(seeder.run(prismaDouble(prisma))).resolves.toMatchObject({ inserted: false });
  });

  it('rethrows any other database error', async () => {
    const prisma = {
      highlightPolicyVersion: {
        count: vi.fn().mockResolvedValue(0),
        create: vi.fn().mockRejectedValue(new Error('connection lost')),
      },
    };

    await expect(seeder.run(prismaDouble(prisma))).rejects.toThrow('connection lost');
  });
});
