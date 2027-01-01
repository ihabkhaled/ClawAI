import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  eventRow,
  uid,
} from '../../../../infrastructure/database/prisma/__tests__/support/incident-rows.helper';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { IncidentQuarantineRepository } from '../incident-quarantine.repository';

const at = (day: number): Date => new Date(Date.UTC(2095, 0, day));

describe.skipIf(!specDatabaseUrl)('IncidentQuarantineRepository on PostgreSQL', () => {
  let db: ReturnType<typeof connectSpecDatabase>;
  let repository: IncidentQuarantineRepository;

  beforeAll(() => {
    db = connectSpecDatabase();
    repository = new IncidentQuarantineRepository(db.prisma);
  });

  afterAll(async () => {
    await db.close();
  });

  const create = (receivedAt: Date, trustStatus: 'QUARANTINED' | 'VALIDATED' = 'QUARANTINED') =>
    db.prisma.orm.public.IncidentEvent.create(eventRow({ receivedAt, trustStatus }));

  it('reads quarantined events only, newest first, after a position', async () => {
    const older = await create(at(1));
    const newer = await create(at(2));
    const valid = await create(at(3), 'VALIDATED');

    const first = await repository.findPage(null, 1);
    expect(first.map((row) => row.eventId)).toEqual([newer.eventId]);
    const next = await repository.findPage(first[0] ?? null, 1);
    expect(next.map((row) => row.eventId)).toEqual([older.eventId]);
    expect(await repository.findOne(older.eventId)).toMatchObject({ eventId: older.eventId });
    expect(await repository.findOne(valid.eventId)).toBeNull();
  });

  it('stores one decision only, and rolls it back when the audit fails', async () => {
    const event = await create(at(1));
    const text = {
      message: 'clean',
      logTail: null,
      flags: ['reviewed'],
      trustStatus: 'VALIDATED' as const,
      quarantineReason: null,
    };
    const stored = () =>
      db.prisma.orm.public.IncidentEvent.where({ eventId: event.eventId }).first();
    const decide = (audit: () => Promise<void>): Promise<boolean> =>
      repository.decide({ eventId: event.eventId, text, audit });

    await expect(decide(() => Promise.reject(new Error('audit')))).rejects.toThrow('audit');
    expect(await stored()).toMatchObject({ trustStatus: 'QUARANTINED', sanitizedMessage: null });
    expect(await decide(() => Promise.resolve())).toBe(true);
    expect(await stored()).toMatchObject({
      trustStatus: 'VALIDATED',
      sanitizedMessage: 'clean',
      sanitizerFlags: ['reviewed'],
    });
    expect(await decide(() => Promise.reject(new Error(uid())))).toBe(false);
  });
});
