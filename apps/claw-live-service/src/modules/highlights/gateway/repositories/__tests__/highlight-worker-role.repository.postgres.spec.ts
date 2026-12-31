import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import type { PrismaService } from '../../../../../infrastructure/database/prisma/prisma.service';

import { HighlightWorkerRoleRepository } from '../highlight-worker-role.repository';

describe.skipIf(!specDatabaseUrl)('HighlightWorkerRoleRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: HighlightWorkerRoleRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new HighlightWorkerRoleRepository(prisma);
  });

  afterAll(async () => close());

  it('applies all the statements together or none of them', async () => {
    const table = `spec_role_${randomUUID().replaceAll('-', '')}`;
    const exists = async (): Promise<boolean> => {
      const rows = await prisma.query(
        prisma.raw.sql`SELECT to_regclass(${table}) IS NOT NULL AS "found"`
          .returnsRow({ found: 'pg/bool@1' })
          .build(),
      );
      return rows[0]?.found === true;
    };

    await expect(
      repository.apply([`CREATE TABLE ${table} (id int)`, 'SELECT * FROM no_such_table']),
    ).rejects.toThrow();
    expect(await exists()).toBe(false);
    await repository.apply([`CREATE TABLE ${table} (id int)`]);
    expect(await exists()).toBe(true);
    await repository.apply([`DROP TABLE ${table}`]);
  });
});
