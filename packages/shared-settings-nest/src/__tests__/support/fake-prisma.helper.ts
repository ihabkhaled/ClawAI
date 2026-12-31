import { type Mock, vi } from 'vitest';

import { createPrismaDouble } from '@claw/shared-utilities/prisma-testing';

import type { TunableSettingsPrismaClient } from '../../types/tunable-settings-prisma.types';

const model = (
  table: string,
  names: string[],
): {
  fields: Record<string, object>;
  storage: { table: string; fields: Record<string, { column: string }> };
} => ({
  fields: Object.fromEntries(names.map((name) => [name, {}])),
  storage: { table, fields: Object.fromEntries(names.map((name) => [name, { column: name }])) },
});
/** The two models every service's contract declares, reduced to what the double checks. */
const contract = {
  domain: {
    namespaces: {
      public: {
        models: {
          TunableSetting: model('tunable_settings', [
            'id',
            'key',
            'value',
            'version',
            'defaultHash',
            'updatedAt',
            'updatedByUserId',
          ]),
          TunableSettingHistory: model('tunable_setting_history', [
            'id',
            'key',
            'action',
            'oldValue',
            'newValue',
            'version',
            'reason',
            'actorUserId',
            'createdAt',
          ]),
        },
      },
    },
  },
  storage: {
    namespaces: {
      public: { entries: { table: { tunable_settings: { uniques: [{ columns: ['key'] }] } } } },
    },
  },
};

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
  return { prisma: createPrismaDouble<TunableSettingsPrismaClient>(contract, client), ...client };
}
