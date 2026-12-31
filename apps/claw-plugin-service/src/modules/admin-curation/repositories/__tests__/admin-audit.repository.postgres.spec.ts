import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { uid } from '../../../../infrastructure/database/prisma/__tests__/support/plugin-rows.helper';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { AdminAuditRepository } from '../admin-audit.repository';

describe.skipIf(!specDatabaseUrl)('AdminAuditRepository on PostgreSQL', () => {
  let close: () => Promise<void>;
  let repository: AdminAuditRepository;

  beforeAll(() => {
    const database = connectSpecDatabase();
    close = database.close;
    repository = new AdminAuditRepository(database.prisma);
  });

  afterAll(async () => close());

  it('reads the newest rows first, filtered by target type when asked', async () => {
    const targetType = uid('type');
    const write = (targetId: string): Promise<void> =>
      repository.write({
        actorId: 'admin',
        action: 'APPROVE',
        targetType,
        targetId,
        summary: { tools: 2, names: ['a'] },
      });
    await write('first');
    await new Promise((resolve) => setTimeout(resolve, 5));
    await write('second');

    const rows = await repository.findRecent(10, targetType);

    expect(rows.map((row) => row.targetId)).toEqual(['second', 'first']);
    expect(rows[0]?.summary).toEqual({ tools: 2, names: ['a'] });
    expect(await repository.findRecent(1, targetType)).toHaveLength(1);
    expect((await repository.findRecent(1000, undefined)).map((row) => row.targetType)).toContain(
      targetType,
    );
  });
});
