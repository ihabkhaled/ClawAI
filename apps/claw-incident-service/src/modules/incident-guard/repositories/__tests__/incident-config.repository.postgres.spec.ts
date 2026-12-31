import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { uid } from '../../../../infrastructure/database/prisma/__tests__/support/incident-rows.helper';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import type { IncidentConfigChange } from '../../../incidents/types/incident-config.types';
import { IncidentAuditRepository } from '../incident-audit.repository';
import { IncidentConfigRepository } from '../incident-config.repository';

describe.skipIf(!specDatabaseUrl)('IncidentConfigRepository on PostgreSQL', () => {
  let db: ReturnType<typeof connectSpecDatabase>;
  let repository: IncidentConfigRepository;

  beforeAll(() => {
    db = connectSpecDatabase();
    repository = new IncidentConfigRepository(db.prisma, new IncidentAuditRepository(db.prisma));
  });

  afterAll(async () => {
    await db.close();
  });

  it('changes a row only from the expected version and audits each change', async () => {
    const key = `spec-${uid()}` as IncidentConfigChange['key'];
    const change = (value: string, expectedVersion: number) =>
      repository.change({ key, value, expectedVersion, actorId: 'admin', reason: 'spec' });

    expect(await change('x', 1)).toBeNull();
    expect(await change('on', 0)).toMatchObject({ value: 'on', version: 1, updatedBy: 'admin' });
    expect(await change('late', 0)).toBeNull();
    expect(await change('off', 1)).toMatchObject({ value: 'off', version: 2 });
    const rows = await repository.findAll();
    expect(rows.find((row) => row.key === key)).toMatchObject({ value: 'off', version: 2 });
    expect(await db.prisma.orm.public.IncidentAudit.where({ target: key }).all()).toHaveLength(2);
  });
});
