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
import { IncidentAuditRepository } from '../../../incident-guard/repositories/incident-audit.repository';
import { FixRequestRepository } from '../fix-request.repository';

const at = (day: number): Date => new Date(Date.UTC(2090, 0, day));

describe.skipIf(!specDatabaseUrl)('FixRequestRepository reads on PostgreSQL', () => {
  let db: ReturnType<typeof connectSpecDatabase>;
  let repository: FixRequestRepository;

  beforeAll(() => {
    db = connectSpecDatabase();
    repository = new FixRequestRepository(db.prisma, new IncidentAuditRepository(db.prisma));
  });

  afterAll(async () => {
    await db.close();
  });

  const incident = () => db.prisma.orm.public.Incident.create(incidentRow());

  it('samples distinct reports of the named users only, newest first, then takes', async () => {
    const { id } = await incident();
    const userId = uid();
    const report = (message: string, day: number, over: Parameters<typeof eventRow>[0] = {}) =>
      db.prisma.orm.public.IncidentEvent.create(
        eventRow({
          incidentId: id,
          userId,
          sanitizedMessage: message,
          receivedAt: at(day),
          ...over,
        }),
      );
    await report('a-oldest', 1);
    await report('m-repeated', 2);
    await report('m-repeated', 3);
    await report('z-newest', 4);
    await report('other-user', 5, { userId: uid() });
    await report('quarantined', 6, { trustStatus: 'QUARANTINED' });

    const samples = await repository.findSamples(id, [userId], 2);
    expect(samples.map((sample) => sample.message)).toEqual(['z-newest', 'm-repeated']);
    expect(samples[0]).toMatchObject({ errorCode: null, logTail: null });
    expect(await repository.findSamples(id, [userId], 10)).toHaveLength(3);
  });

  it('pages requests newest first', async () => {
    const create = async (day: number) =>
      db.prisma.orm.public.FixRequest.create({
        incidentId: (await incident()).id,
        state: 'REVIEWED',
        createdAt: at(day),
      });
    const older = await create(1);
    const newer = await create(2);

    const first = await repository.findPage(null, 1);
    expect(first.map((row) => row.id)).toEqual([newer.id]);
    const next = await repository.findPage(first[0] ?? null, 1);
    expect(next.map((row) => row.id)).toEqual([older.id]);
    expect(await repository.findById(older.id)).toMatchObject({ state: 'REVIEWED' });
  });
});
