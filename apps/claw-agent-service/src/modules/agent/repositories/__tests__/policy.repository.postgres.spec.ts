import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { PolicyRepository } from '../policy.repository';

describe.skipIf(!specDatabaseUrl)('PolicyRepository on PostgreSQL', () => {
  let repository: PolicyRepository;
  let prisma: PrismaService;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    prisma = database.prisma;
    repository = new PolicyRepository(prisma);
    close = database.close;
  });

  afterAll(async () => close());

  const rule = (over: Record<string, unknown> = {}) =>
    repository.create({ name: randomUUID(), kind: 'ALLOW', pattern: 'ls', ...over });

  const storedMatcher = async (id: string): Promise<string | null> => {
    const [row] = await prisma.query(
      prisma.raw
        .sql`SELECT "targetMatcherJson"::text AS "matcher" FROM "access_policies" WHERE "id" = ${id}`
        .returnsRow({ matcher: 'pg/text@1' })
        .build(),
    );
    return row?.matcher ?? null;
  };

  it('creates, reads, toggles and deletes a policy', async () => {
    const policy = await rule({ description: 'why' });

    expect(policy).toMatchObject({ isActive: true, riskLabel: 'LOW', description: 'why' });
    expect(await repository.findById(policy.id)).toEqual(policy);
    expect((await repository.setActive(policy.id, false)).isActive).toBe(false);
    await repository.deleteById(policy.id);
    expect(await repository.findById(policy.id)).toBeNull();
    await expect(repository.deleteById(policy.id)).rejects.toThrow('AccessPolicy');
    await expect(repository.setActive(policy.id, true)).rejects.toThrow('AccessPolicy');
  });

  it('upserts a global policy by name, keeping one row and storing JSON null for no matcher', async () => {
    const name = randomUUID();
    const data = { name, kind: 'DENY' as const, pattern: 'rm', targetMatcherJson: null };

    const created = await repository.upsertByName(name, data);
    expect(await storedMatcher(created.id)).toBe('null');
    const updated = await repository.upsertByName(name, {
      ...data,
      pattern: 'dd',
      targetMatcherJson: { path: '/etc' },
    });
    expect(updated).toMatchObject({ id: created.id, pattern: 'dd' });
    expect(updated.targetMatcherJson).toEqual({ path: '/etc' });
    const cleared = await repository.upsertByName(name, data);
    expect(cleared.id).toBe(created.id);
    expect(await storedMatcher(created.id)).toBe('null');
  });

  it('lists active policies by priority then age, and all of them in list', async () => {
    const low = await rule({ priority: 9001 });
    const high = await rule({ priority: 9002 });
    const off = await rule({ priority: 9003, isActive: false });
    const mine = new Set([low.id, high.id, off.id]);
    const own = (list: { id: string }[]): string[] =>
      list.map((row) => row.id).filter((id) => mine.has(id));

    expect(own(await repository.findActive())).toEqual([high.id, low.id]);
    expect(own(await repository.list())).toEqual([off.id, high.id, low.id]);
  });

  it('scopes a capability class to global policies and the user’s organizations', async () => {
    const userId = randomUUID();
    const organization = await prisma.orm.public.Organization.create({
      name: 'o',
      slug: randomUUID(),
    });
    await prisma.orm.public.OrganizationMember.create({
      organizationId: organization.id,
      userId,
    });
    const global = await rule({ capabilityClass: 'BROWSER', priority: 1 });
    const own = await rule({ capabilityClass: 'BROWSER', orgId: organization.id, priority: 2 });
    const foreign = await rule({ capabilityClass: 'BROWSER', orgId: randomUUID() });
    const legacy = await rule();

    const orgIds = await repository.findOrgIdsForUser(userId);
    expect(orgIds).toEqual([organization.id]);
    const found = (await repository.findActiveForCapabilityClass('BROWSER', orgIds)).map(
      (row) => row.id,
    );
    expect(found.indexOf(own.id)).toBeLessThan(found.indexOf(global.id));
    expect(found).not.toContain(foreign.id);
    expect(found).not.toContain(legacy.id);
    const anonymous = (await repository.findActiveForCapabilityClass('BROWSER')).map(
      (row) => row.id,
    );
    expect(anonymous).toContain(global.id);
    expect(anonymous).not.toContain(own.id);
  });
});
