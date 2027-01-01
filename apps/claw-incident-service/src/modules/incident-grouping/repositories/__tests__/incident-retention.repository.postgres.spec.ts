import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  eventRow,
  incidentRow,
  uid,
} from '../../../../infrastructure/database/prisma/__tests__/support/incident-rows.helper';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { IncidentRetentionRepository } from '../incident-retention.repository';

// The purge methods are table wide. Every row meant to be purged is dated 1990, far older than any other spec's rows.
const CUTOFF = new Date('1991-01-01T00:00:00Z');
const OLD = new Date('1990-01-01T00:00:00Z');
const RECENT = new Date('1992-01-01T00:00:00Z');

describe.skipIf(!specDatabaseUrl)('IncidentRetentionRepository on PostgreSQL', () => {
  let db: ReturnType<typeof connectSpecDatabase>;
  let repository: IncidentRetentionRepository;

  beforeAll(() => {
    db = connectSpecDatabase();
    repository = new IncidentRetentionRepository(db.prisma);
  });

  afterAll(async () => {
    await db.close();
  });

  const events = (): typeof db.prisma.orm.public.IncidentEvent =>
    db.prisma.orm.public.IncidentEvent;

  it('deletes at most `take` expired events, oldest first', async () => {
    const [first, second, live] = [
      eventRow({ expiresAt: OLD }),
      eventRow({ expiresAt: new Date('1990-06-01T00:00:00Z') }),
      eventRow({ expiresAt: RECENT }),
    ];
    for (const row of [second, live, first]) await events().create(row);
    const left = async (): Promise<string[]> =>
      (
        await events()
          .where((event) => event.eventId.in([first.eventId, second.eventId, live.eventId]))
          .all()
      ).map((event) => event.eventId);

    expect(await repository.deleteExpiredEvents(CUTOFF, 1)).toBe(1);
    expect((await left()).sort()).toEqual([second.eventId, live.eventId].sort());
    expect(await repository.deleteExpiredEvents(CUTOFF, 10)).toBe(1);
    expect(await left()).toEqual([live.eventId]);
    expect(await repository.deleteExpiredEvents(CUTOFF, 10)).toBe(0);
  });

  it('deletes counters of days before the cutoff day only', async () => {
    const fingerprint = uid();
    for (const day of ['1990-12-31', '1991-01-01']) {
      await db.prisma.orm.public.IncidentCounter.create({ day, fingerprint, outcome: 'FAILURE' });
    }

    expect(await repository.deleteOldCounters(new Date('1991-01-01T23:00:00Z'), 10)).toBe(1);
    const kept = await db.prisma.orm.public.IncidentCounter.where({ fingerprint }).all();
    expect(kept.map((counter) => counter.day)).toEqual(['1991-01-01']);
    expect(await repository.deleteOldCounters(CUTOFF, 10)).toBe(0);
  });

  it('deletes replaced and revoked keys by their own date, never an active one', async () => {
    const userId = uid();
    const key = async (
      status: 'ACTIVE' | 'ROTATED' | 'REVOKED',
      dates: { createdAt?: Date; revokedAt?: Date; graceEndsAt?: Date },
    ): Promise<string> =>
      (
        await db.prisma.orm.public.InstallationKey.create({
          userId,
          installationId: uid(),
          publicKey: uid(),
          status,
          createdAt: OLD,
          ...dates,
        })
      ).id;
    await key('REVOKED', { revokedAt: OLD });
    await key('ROTATED', { graceEndsAt: OLD });
    await key('REVOKED', {});
    const kept = [
      await key('ACTIVE', {}),
      await key('REVOKED', { revokedAt: RECENT }),
      await key('ROTATED', { graceEndsAt: RECENT }),
      await key('ROTATED', { createdAt: RECENT }),
    ];

    expect(await repository.deleteInactiveKeys(CUTOFF, 2)).toBe(2);
    expect(await repository.deleteInactiveKeys(CUTOFF, 10)).toBe(1);
    expect(await repository.deleteInactiveKeys(CUTOFF, 10)).toBe(0);
    const left = await db.prisma.orm.public.InstallationKey.where({ userId }).all();
    expect(left.map((row) => row.id).sort()).toEqual(kept.sort());
  });

  it('deletes groups not seen since the cutoff and unlinks their events', async () => {
    const old = await db.prisma.orm.public.Incident.create(incidentRow({ lastSeenAt: OLD }));
    const seen = await db.prisma.orm.public.Incident.create(incidentRow({ lastSeenAt: RECENT }));
    const event = await events().create(eventRow({ incidentId: old.id }));

    expect(await repository.deleteOldIncidents(CUTOFF, 10)).toBe(1);
    expect(await db.prisma.orm.public.Incident.where({ id: old.id }).first()).toBeNull();
    expect(await db.prisma.orm.public.Incident.where({ id: seen.id }).first()).not.toBeNull();
    expect((await events().where({ eventId: event.eventId }).first())?.incidentId).toBeNull();
    expect(await repository.deleteOldIncidents(CUTOFF, 10)).toBe(0);
  });

  it('pages the ungrouped valid events received before the cutoff, oldest first', async () => {
    const at = new Date('1980-01-01T00:00:00Z');
    const later = new Date('1980-01-02T00:00:00Z');
    const [a, b] = [uid(), uid()].sort();
    await events().create(eventRow({ eventId: b, receivedAt: at }));
    await events().create(eventRow({ eventId: a, receivedAt: at }));
    const last = await events().create(eventRow({ receivedAt: later }));
    await events().create(eventRow({ receivedAt: at, groupedAt: at }));
    await events().create(eventRow({ receivedAt: at, trustStatus: 'QUARANTINED' }));
    const before = new Date('1981-01-01T00:00:00Z');

    const page = await repository.findUngrouped(before, null, 2);
    expect(page).toEqual([
      { eventId: a, receivedAt: at },
      { eventId: b, receivedAt: at },
    ]);
    const next = await repository.findUngrouped(before, page[1] ?? null, 5);
    expect(next).toEqual([{ eventId: last.eventId, receivedAt: later }]);
  });
});
