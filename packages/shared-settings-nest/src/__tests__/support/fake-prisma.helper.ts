import { type Mock, vi } from 'vitest';

import type { TunableSettingsPrismaClient } from '../../types/tunable-settings-prisma.types';

export const NOW = new Date('2026-12-12T10:00:00.000Z');

/** A table row as Prisma returns it. */
export function row(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'row-1',
    key: 'demo.limit',
    value: '8',
    version: 1,
    defaultHash: 'abcdabcdabcdabcd',
    updatedAt: NOW,
    updatedByUserId: 'admin-1',
    ...overrides,
  };
}

/** A fake Prisma client: every delegate is a spy, and a transaction hands its callback the same delegates. */
export type FakePrisma = {
  prisma: TunableSettingsPrismaClient;
  spies: { $executeRaw: Mock; $transaction: Mock };
  tunableSetting: Record<
    'findMany' | 'findUnique' | 'createMany' | 'updateMany' | 'deleteMany',
    Mock
  >;
  tunableSettingHistory: Record<'findMany' | 'create' | 'aggregate', Mock>;
};

export function buildFakePrisma(): FakePrisma {
  const tunableSetting = {
    findMany: vi.fn().mockResolvedValue([row()]),
    findUnique: vi.fn().mockResolvedValue(row()),
    createMany: vi.fn().mockResolvedValue({ count: 1 }),
    updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
  };
  const tunableSettingHistory = {
    findMany: vi.fn().mockResolvedValue([]),
    create: vi.fn().mockResolvedValue({}),
    aggregate: vi.fn().mockResolvedValue({ _max: { version: null } }),
  };
  const client = { tunableSetting, tunableSettingHistory };
  const prisma = {
    ...client,
    $executeRaw: vi.fn().mockResolvedValue(1),
    $transaction: vi.fn(async (work: (tx: typeof client) => Promise<unknown>) => work(client)),
  };
  return { prisma: prisma as unknown as TunableSettingsPrismaClient, spies: prisma, ...client };
}
