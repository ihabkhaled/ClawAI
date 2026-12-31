import { vi } from 'vitest';

import { type PrismaService } from '../../database/prisma/prisma.service';
import { createPaygFinalizeStore } from '../payg-finalize.store';
import { prismaDouble } from '../../database/prisma/__tests__/support/prisma-double.helper';

const HOLD = {
  metered: true,
  maxOutputTokens: 100,
  clamped: false,
  reservationId: 'res-1',
  heldMicroUsd: 50_000,
  availableAfterMicroUsd: 1_000_000,
  reason: null,
};

type Row = {
  reservationId: string;
  body: string;
  hold: string;
  attempts: number;
  firstFailedAt: Date;
  createdAt: Date;
};

/** Just enough of the Prisma delegate: rows by reservation id, `upsert` with an empty update keeps the first row. */
function fakePrisma(): { prisma: PrismaService; rows: Map<string, Row> } {
  const rows = new Map<string, Row>();
  const delegate = {
    upsert: vi.fn((args: { where: { reservationId: string }; create: Omit<Row, 'createdAt'> }) => {
      if (!rows.has(args.where.reservationId)) {
        rows.set(args.where.reservationId, { ...args.create, createdAt: new Date() });
      }
      return Promise.resolve();
    }),
    deleteMany: vi.fn((args: { where: { reservationId: string } }) => {
      rows.delete(args.where.reservationId);
      return Promise.resolve({ count: 1 });
    }),
    findMany: vi.fn((args: { take: number }) =>
      Promise.resolve([...rows.values()].slice(0, args.take)),
    ),
  };
  return { prisma: prismaDouble({ paygPendingFinalize: delegate }), rows };
}

const ENTRY = {
  reservationId: 'res-1',
  body: { reservationId: 'res-1', usage: { promptTokens: 1 }, searchCalls: 0 },
  hold: HOLD,
  attempts: 2,
  firstFailedAt: '2026-12-24T10:00:00.000Z',
};

describe('payg finalize store', () => {
  it('keeps a settle across a restart: what was saved is what is loaded', async () => {
    const { prisma } = fakePrisma();
    await createPaygFinalizeStore(prisma).save(ENTRY);

    const reloaded = await createPaygFinalizeStore(prisma).loadPending();

    expect(reloaded).toEqual([ENTRY]);
  });

  it('saves one row however often the same settle is saved', async () => {
    const { prisma, rows } = fakePrisma();
    const store = createPaygFinalizeStore(prisma);
    await store.save(ENTRY);
    await store.save({ ...ENTRY, attempts: 9 });

    expect(rows.size).toBe(1);
    expect((await store.loadPending())[0]?.attempts).toBe(2);
  });

  it('removes a booked settle, and removing a missing one is harmless', async () => {
    const { prisma, rows } = fakePrisma();
    const store = createPaygFinalizeStore(prisma);
    await store.save(ENTRY);
    await store.remove('res-1');
    await store.remove('res-1');

    expect(rows.size).toBe(0);
    expect(await store.loadPending()).toEqual([]);
  });

  it('skips a row whose text is not JSON instead of throwing at boot', async () => {
    const { prisma, rows } = fakePrisma();
    rows.set('res-x', {
      reservationId: 'res-x',
      body: '{broken',
      hold: JSON.stringify(HOLD),
      attempts: 0,
      firstFailedAt: new Date(),
      createdAt: new Date(),
    });
    await createPaygFinalizeStore(prisma).save(ENTRY);

    const loaded = await createPaygFinalizeStore(prisma).loadPending();

    expect(loaded.map((entry) => entry.reservationId)).toEqual(['res-1']);
  });

  it('stores no credential: the saved text is ids and counts only', async () => {
    const { prisma, rows } = fakePrisma();
    await createPaygFinalizeStore(prisma).save(ENTRY);
    const row = rows.get('res-1');

    expect(`${row?.body} ${row?.hold}`).not.toMatch(
      /secret|authorization|bearer|password|api[_-]?key|inter-?service/iu,
    );
  });
});
