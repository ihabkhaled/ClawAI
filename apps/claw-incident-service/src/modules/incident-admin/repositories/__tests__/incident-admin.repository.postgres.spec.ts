import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  incidentRow,
  uid,
} from '../../../../infrastructure/database/prisma/__tests__/support/incident-rows.helper';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { IncidentAdminRepository } from '../incident-admin.repository';

// Paging reads the whole table: these rows are dated far in the future, so they are always the newest.
const at = (day: number): Date => new Date(Date.UTC(2090, 0, day));

describe.skipIf(!specDatabaseUrl)('IncidentAdminRepository on PostgreSQL', () => {
  let db: ReturnType<typeof connectSpecDatabase>;
  let repository: IncidentAdminRepository;

  beforeAll(() => {
    db = connectSpecDatabase();
    repository = new IncidentAdminRepository(db.prisma);
  });

  afterAll(async () => {
    await db.close();
  });

  it('lists incidents most recently seen first, by state, and continues after a position', async () => {
    const create = (lastSeenAt: Date, state: 'GROUPED' | 'QUARANTINED') =>
      db.prisma.orm.public.Incident.create(incidentRow({ lastSeenAt, state }));
    const older = await create(at(1), 'GROUPED');
    const tied = [await create(at(2), 'GROUPED'), await create(at(2), 'GROUPED')];
    const other = await create(at(3), 'QUARANTINED');
    const [high, low] = tied
      .map((row) => row.id)
      .sort()
      .reverse();

    const all = await repository.findIncidents(undefined, null, 4);
    expect(all.map((row) => row.id)).toEqual([other.id, high, low, older.id]);
    const grouped = await repository.findIncidents('GROUPED', null, 1);
    expect(grouped.map((row) => row.id)).toEqual([high]);
    const next = await repository.findIncidents('GROUPED', grouped[0] ?? null, 2);
    expect(next.map((row) => row.id)).toEqual([low, older.id]);
    expect(await repository.findIncident(older.id)).toMatchObject({ lastSeenAt: at(1) });
    expect(await repository.findIncident(uid())).toBeNull();
  });

  it('pages the audit trail newest first', async () => {
    const create = (when: Date) =>
      db.prisma.orm.public.IncidentAudit.create({ action: 'spec', target: uid(), at: when });
    const oldest = await create(at(1));
    const tied = [await create(at(2)), await create(at(2))];
    const [high, low] = tied
      .map((row) => row.id)
      .sort()
      .reverse();

    const first = await repository.findAuditRows(null, 1);
    expect(first.map((row) => row.id)).toEqual([high]);
    const next = await repository.findAuditRows(first[0] ?? null, 2);
    expect(next.map((row) => row.id)).toEqual([low, oldest.id]);
    expect(await repository.findAuditRow(oldest.id)).toMatchObject({ at: at(1), actorId: null });
    expect(await repository.findAuditRow(uid())).toBeNull();
  });
});
