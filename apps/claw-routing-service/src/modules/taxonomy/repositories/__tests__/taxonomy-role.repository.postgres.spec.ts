import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DomainTag, type TaxonomyRoleCreateInput } from '../../../../generated/prisma';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { TaxonomyRoleRepository } from '../taxonomy-role.repository';

describe.skipIf(!specDatabaseUrl)('TaxonomyRoleRepository on PostgreSQL', () => {
  let repository: TaxonomyRoleRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    repository = new TaxonomyRoleRepository(database.prisma);
    close = database.close;
  });

  afterAll(async () => close());

  const role = (
    roleKey: string,
    industryKey: string,
    domainKey: DomainTag = DomainTag.LEGAL,
  ): TaxonomyRoleCreateInput => ({
    roleKey,
    displayName: `Role ${roleKey}`,
    industryKey,
    domainKey,
  });

  it('creates, finds and pages roles of an industry by key, domain and search', async () => {
    const industry = randomUUID();
    const b = await repository.create(role(`${industry}-b`, industry));
    await repository.create(role(`${industry}-a`, industry, DomainTag.CODING));

    expect(await repository.findById(b.id)).toEqual(b);
    expect(await repository.findByKey(b.roleKey)).toEqual(b);
    expect(await repository.findById('missing')).toBeNull();
    const page = await repository.list({ industry, skip: 1, take: 5 });
    expect(page).toMatchObject({ total: 2, items: [{ roleKey: b.roleKey }] });
    const coding = await repository.list({
      industry,
      domain: DomainTag.CODING,
      skip: 0,
      take: 5,
    });
    expect(coding.items.map((item) => item.roleKey)).toEqual([`${industry}-a`]);
    const searched = await repository.list({
      search: `ROLE ${industry}-B`,
      skip: 0,
      take: 5,
    });
    expect(searched).toMatchObject({ total: 1, items: [{ id: b.id }] });
  });

  it('upserts by key, changing only what the update names', async () => {
    const roleKey = randomUUID();
    const created = await repository.upsertByKey(roleKey, role('ignored', 'one'), {});
    const changed = await repository.upsertByKey(roleKey, role(roleKey, 'two'), {
      displayName: 'New',
    });
    const kept = await repository.upsertByKey(roleKey, role(roleKey, 'three'), {});

    expect(created.roleKey).toBe(roleKey);
    expect(changed).toMatchObject({ id: created.id, displayName: 'New', industryKey: 'one' });
    expect(kept).toMatchObject({ id: created.id, displayName: 'New', industryKey: 'one' });
  });
});
