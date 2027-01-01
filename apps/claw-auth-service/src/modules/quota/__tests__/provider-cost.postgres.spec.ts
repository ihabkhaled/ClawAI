// The monthly provider-cost sum against a REAL PostgreSQL (REQ-QUOTA-001): what is added, what is left out, and that
// the (user_id, month_key) index serves it. Runs only when PROVIDER_COST_PG_URL names a THROWAWAY database with every
// auth migration applied (never prod or dev data). Run it on its own: other specs in a shared worker mock the client.
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createPrismaDatabase, type PrismaDatabase } from '../../../generated/prisma/client';
import { WeightedUsageRepository } from '../repositories/weighted-usage.repository';

const URL = process.env['PROVIDER_COST_PG_URL'] ?? process.env['CLAW_SPEC_DATABASE_URL'];
const MONTH = '2026-12';
const NOW = new Date(`${MONTH}-24T12:00:00.000Z`);

describe.skipIf(URL === undefined)('monthly provider cost on a real PostgreSQL', () => {
  let prisma: PrismaDatabase;
  let repository: WeightedUsageRepository;
  const user = `pg-${randomUUID()}`;

  const row = (cost: bigint | null, extra: Record<string, unknown> = {}) => {
    const id = randomUUID();
    return {
      userId: user,
      reservationId: id,
      requestId: id,
      provider: 'GEMINI',
      model: 'm',
      actualCostMicroUsd: cost,
      dayKey: `${MONTH}-24`,
      weekKey: '2026-W52',
      monthKey: MONTH,
      ...extra,
    };
  };

  beforeAll(async () => {
    prisma = createPrismaDatabase(URL as string);
    repository = new WeightedUsageRepository(prisma as never);
    await prisma.orm.public.WeightedUsageRecord.createAndCount([
      // Counted: 3_000_000_000 is over a 32-bit integer on purpose.
      row(3_000_000_000n, { state: 'FINALIZED' }),
      // A free request on a credit connector is stored on the metered path, and the platform paid it.
      row(7n, { state: 'FINALIZED', isPayg: true, isFreeAllowance: true }),
      row(5n, { state: 'RELEASED' }),
      // Still running, or never settled: counted at the cost expected at admission.
      row(null, { state: 'RESERVED', estimatedCostMicroUsd: 900n }),
      // Not counted: paid from credit (also while open), unpriced, given back, another month, another user.
      row(1_000n, { state: 'FINALIZED', isPayg: true }),
      row(null, { state: 'FINALIZED' }),
      row(null, { state: 'RESERVED', isPayg: true, estimatedCostMicroUsd: 900n }),
      row(null, { state: 'RELEASED', estimatedCostMicroUsd: 900n }),
      row(1_000n, { state: 'FINALIZED', monthKey: '2026-11' }),
      row(1_000n, { state: 'FINALIZED', userId: `${user}-other` }),
    ]);
    // Enough other rows, spread over a year of months per user, that the planner has a reason to use the index.
    await prisma.execute(
      prisma.raw.sql`
      INSERT INTO weighted_usage_records
        (id, user_id, reservation_id, request_id, provider, model, day_key, week_key, month_key)
      SELECT 'f' || n, 'filler-' || (n % 50), 'fr' || n, 'fr' || n, 'GEMINI', 'm', '2026-12-24', '2026-W52',
             '2026-' || lpad((1 + (n / 50) % 12)::text, 2, '0')
      FROM generate_series(1, 60000) AS n`
        .affectedCount()
        .build(),
    );
    await prisma.execute(prisma.raw.sql`ANALYZE weighted_usage_records`.affectedCount().build());
  }, 60_000);

  afterAll(async () => {
    await prisma.close();
  });

  it('adds only what the platform paid, as a BigInt', async () => {
    await expect(repository.sumPlatformCostMicroUsd(user, NOW)).resolves.toBe(3_000_000_912n);
  });

  it('answers 0 for a user with no rows, and for rows with no cost', async () => {
    await expect(repository.sumPlatformCostMicroUsd('nobody', NOW)).resolves.toBe(0n);
    await expect(repository.sumPlatformCostMicroUsd('filler-1', NOW)).resolves.toBe(0n);
  });

  it('is served by the user and month index', async () => {
    const plan = await prisma.query(
      prisma.raw.sql`EXPLAIN SELECT SUM(actual_cost_micro_usd) FROM weighted_usage_records
       WHERE user_id = 'filler-1' AND month_key = '2026-12' AND is_payg = false`
        .returnsRow({ 'QUERY PLAN': 'pg/text@1' })
        .build(),
    );
    const text = plan.map((line) => line['QUERY PLAN']).join('\n');
    expect(text).toContain('weighted_usage_records_user_id_month_key_idx');
    expect(text).not.toContain('Seq Scan');
  });
});
