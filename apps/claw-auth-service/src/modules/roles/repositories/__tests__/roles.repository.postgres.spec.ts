import { randomUUID } from 'node:crypto';
import { Permission } from '@claw/shared-types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { seedUser } from '../../../../infrastructure/database/prisma/__tests__/support/spec-factories.helper';
import { type PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { RolesRepository } from '../roles.repository';

const [first, second] = Object.values(Permission) as [Permission, Permission];

describe.skipIf(!specDatabaseUrl)('RolesRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;
  let repository: RolesRepository;

  beforeAll(() => {
    const database = connectSpecDatabase();
    prisma = database.prisma;
    close = database.close;
    repository = new RolesRepository(prisma);
  });

  afterAll(async () => close());

  const newRole = (permissions: Permission[] = [first]) => {
    const slug = `spec-${randomUUID()}`;
    return repository.create({ slug, name: slug, isAssignable: true, permissions });
  };
  const grants = async (id: string) =>
    (await repository.findById(id))?.permissions.map((grant) => grant.permission);

  it('creates, reads and updates a role', async () => {
    const role = await newRole();
    const bare = await newRole([]);

    expect((await repository.findBySlug(role.slug))?.id).toBe(role.id);
    expect(await grants(role.id)).toEqual([first]);
    expect(bare.permissions).toEqual([]);
    const all = (await repository.findAll()).map((row) => row.id);
    expect(all.indexOf(role.id)).toBeLessThan(all.indexOf(bare.id));
    const updated = await repository.update(role.id, { description: 'd', isAssignable: false });
    expect(updated).toMatchObject({ name: role.name, description: 'd', isAssignable: false });
    expect((await repository.update(role.id, { name: 'renamed' })).name).toBe('renamed');
    await expect(repository.update('missing', {})).rejects.toThrow('Role');
  });

  it('replaces grants only when authorised, and remembers offers on a system role', async () => {
    const role = await newRole();
    await seedUser(prisma, { roleId: role.id });

    await expect(
      repository.replacePermissions(role.id, [second], async () => {
        throw new Error('refused');
      }),
    ).rejects.toThrow('refused');
    expect(await grants(role.id)).toEqual([first]);
    const result = await repository.replacePermissions(role.id, [second, second], async () => {});
    expect(result).toMatchObject({ before: [first], userCount: 1 });
    expect(await grants(role.id)).toEqual([second]);
    expect(await repository.replacePermissions('missing', [], async () => {})).toBeNull();
    await prisma.orm.public.Role.where({ id: role.id }).updateAndCount({ isSystem: true });
    const system = await repository.replacePermissions(role.id, [first], async () => {});
    expect([...(system?.role.offeredPermissions ?? [])].sort()).toEqual([first, second].sort());
  });

  it('deletes a role only while nobody holds it', async () => {
    const held = await newRole();
    const user = await seedUser(prisma, { roleId: held.id, isSuperAdmin: true });
    const free = await newRole();

    expect(await repository.deleteUnlessAssigned(held.id)).toBe(1);
    expect(await repository.findById(held.id)).not.toBeNull();
    expect(await repository.deleteUnlessAssigned(free.id)).toBe(0);
    expect(await repository.findById(free.id)).toBeNull();
    expect(await repository.findUserRoleFacts(user.id)).toEqual({
      role: 'USER',
      roleId: held.id,
    });
    expect(await repository.isSuperAdminActor(user.id)).toBe(true);
    expect(await repository.isSuperAdminActor('missing')).toBe(false);
  });
});
