// The hourly limit on file-try refunds against a REAL PostgreSQL: turns asking at the same moment, from two server
// copies, get no more places than the limit. Runs only when FILE_TRY_PG_URL names a THROWAWAY database with every auth
// migration applied (never prod or dev data). Run it on its own.
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { createPrismaDatabase, type PrismaDatabase } from '../../../../generated/prisma/client';
import { FeatureUsageRepository } from '../../../quota/repositories/feature-usage.repository';
import { createDefaultSettingsReader } from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { FileTryRefundService } from '../file-try-refund.service';

const URL = process.env['FILE_TRY_PG_URL'] ?? process.env['CLAW_SPEC_DATABASE_URL'];
const TURNS = 30;
const LIMIT = 10;

describe.skipIf(URL === undefined)('file-try refund limit on a real PostgreSQL', () => {
  const clients: PrismaDatabase[] = [];
  const user = `pg-${randomUUID()}`;

  const replica = () => {
    const prisma = createPrismaDatabase(URL as string);
    clients.push(prisma);
    return new FileTryRefundService(
      new FeatureUsageRepository(prisma as never),
      {
        findByPrefix: vi.fn(async (_: string, prefix: string) => [
          { id: prefix, chargeId: `${prefix}a`, totalTokens: 10, refundedAt: null },
        ]),
        refund: vi.fn(),
      } as never,
      { giveBackToWindows: vi.fn() } as never,
      { refund: vi.fn(async () => ({ pending: false, refundedMicroUsd: 1 })) } as never,
      { findHoldRequestIdsByPrefix: vi.fn(async () => []) } as never,
      createDefaultSettingsReader(),
    );
  };

  beforeAll(async () => {
    const prisma = createPrismaDatabase(URL as string);
    clients.push(prisma);
    await prisma.orm.public.FeatureUsageRecord.createAndCount(
      Array.from({ length: TURNS }, (_, n) => ({
        userId: user,
        feature: 'FILE_GENERATION' as const,
        requestId: `file:m${String(n)}:0:0`,
        state: 'RELEASED' as const,
        releaseCode: 'SCAN_REFUSED',
        releasedAt: new Date(),
        tryRefundState: 'PENDING',
        window: 'DAY' as const,
        periodKey: '2026-12-25',
      })),
    );
  }, 60_000);

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.close()));
  });

  it('gives no more places than the limit to turns asking together', async () => {
    const replicas = [replica(), replica()];
    const answers = await Promise.all(
      Array.from({ length: TURNS }, (_, n) =>
        (replicas[n % 2] as FileTryRefundService).refundTurn(user, {
          userMessageId: `m${String(n)}`,
          regenerateCounter: 0,
        }),
      ),
    );
    expect(answers.filter((answer) => answer.state === 'REFUNDED')).toHaveLength(LIMIT);
    expect(answers.filter((answer) => answer.state === 'CAPPED')).toHaveLength(TURNS - LIMIT);
  }, 60_000);
});
