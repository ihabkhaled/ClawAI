import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import { type Permission } from '@claw/shared-types';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type Role } from '../../../generated/prisma';
import {
  type CreateRoleData,
  type ReplacedRolePermissions,
  type RolePermissionWriteFacts,
  type UpdateRoleData,
  type UserRoleFacts,
} from '../types/roles.types';
import { lockRoleRows } from '../utilities/lock-rows.utility';

@Injectable()
export class RolesRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(): Promise<Array<Role & { permissions: { permission: string }[] }>> {
    return this.prisma.orm.public.Role.include('permissions', (permissions) =>
      permissions.select('permission'),
    )
      .orderBy((role) => role.createdAt.asc())
      .all();
  }

  async findById(id: string): Promise<(Role & { permissions: { permission: string }[] }) | null> {
    return this.prisma.orm.public.Role.where({ id })
      .include('permissions', (permissions) => permissions.select('permission'))
      .first();
  }

  async findBySlug(
    slug: string,
  ): Promise<(Role & { permissions: { permission: string }[] }) | null> {
    return this.prisma.orm.public.Role.where({ slug })
      .include('permissions', (permissions) => permissions.select('permission'))
      .first();
  }

  async create(data: CreateRoleData): Promise<Role & { permissions: { permission: string }[] }> {
    return this.prisma.transaction(async (tx) => {
      const role = await tx.orm.public.Role.create({
        slug: data.slug,
        name: data.name,
        description: data.description,
        isAssignable: data.isAssignable,
        isSystem: false,
      });
      if (data.permissions.length > 0) {
        await tx.orm.public.RolePermission.createAndCount(
          data.permissions.map((permission) => ({ roleId: role.id, permission })),
        );
      }
      return requireRow(
        await tx.orm.public.Role.where({ id: role.id })
          .include('permissions', (permissions) => permissions.select('permission'))
          .first(),
        'Role',
      );
    });
  }

  async update(
    id: string,
    data: UpdateRoleData,
  ): Promise<Role & { permissions: { permission: string }[] }> {
    return this.prisma.orm.public.Role.where({ id })
      .include('permissions', (permissions) => permissions.select('permission'))
      .updateFirst({
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.description !== undefined ? { description: data.description } : {}),
        ...(data.isAssignable !== undefined ? { isAssignable: data.isAssignable } : {}),
      })
      .then((row) => requireRow(row, 'Role'));
  }

  /**
   * Deletes the role only while nobody holds it. The count and the delete share a row lock that
   * every role assignment also takes: without it an assignment in between would be silently nulled
   * by the foreign key. Returns how many users still hold the role (0 means it was deleted).
   */
  async deleteUnlessAssigned(id: string): Promise<number> {
    return this.prisma.transaction(async (tx) => {
      await tx.query(
        tx.raw.sql`SELECT "id" FROM "roles" WHERE "id" = ${id} FOR UPDATE`
          .returnsRow({ id: 'pg/text@1' })
          .build(),
      );
      const userCount = (
        await tx.orm.public.User.where({ roleId: id }).aggregate((agg) => ({ total: agg.count() }))
      ).total;
      if (userCount === 0) {
        requireRow(await tx.orm.public.Role.where({ id }).deleteFirst(), 'Role');
      }
      return userCount;
    });
  }

  /**
   * Atomically replaces a role's grants. `authorize` sees the grants and the number of holders under
   * the role's row lock and refuses by throwing, so nothing changes between check and write. On a
   * system role every grant seen or written is also marked offered, so a removed default stays
   * removed. Returns null when the role no longer exists.
   */
  async replacePermissions(
    id: string,
    permissions: Permission[],
    authorize: (facts: RolePermissionWriteFacts) => Promise<void>,
  ): Promise<ReplacedRolePermissions | null> {
    return this.prisma.transaction(async (tx) => {
      await lockRoleRows(tx, [id]);
      const current = await tx.orm.public.Role.where({ id })
        .include('permissions', (grants) => grants.select('permission'))
        .first();
      if (!current) {
        return null;
      }
      const before = current.permissions.map((grant) => grant.permission);
      const userCount = (
        await tx.orm.public.User.where({ roleId: id }).aggregate((agg) => ({ total: agg.count() }))
      ).total;
      await authorize({ isSystem: current.isSystem, before, userCount });
      await tx.orm.public.RolePermission.where({ roleId: id }).deleteAndCount();
      await tx.orm.public.RolePermission.createAndCount(
        permissions.map((permission) => ({ roleId: id, permission })),
        { onConflict: 'skip' },
      );
      if (current.isSystem) {
        const offered = [...new Set([...current.offeredPermissions, ...before, ...permissions])];
        requireRow(
          await tx.orm.public.Role.where({ id }).updateFirst({ offeredPermissions: offered }),
          'Role',
        );
      }
      const role = requireRow(
        await tx.orm.public.Role.where({ id })
          .include('permissions', (grants) => grants.select('permission'))
          .first(),
        'Role',
      );
      return { role, before, userCount };
    });
  }

  /** The two role columns of one account, read fresh for a permission decision. */
  async findUserRoleFacts(userId: string): Promise<UserRoleFacts | null> {
    return this.prisma.orm.public.User.where({ id: userId }).select('role', 'roleId').first();
  }

  /**
   * Reads whether an actor is the super administrator.
   *
   * Read here rather than through UsersService because UsersModule imports
   * RolesModule, so the reverse dependency would be a cycle. Same service, same
   * database, so this stays inside the ownership boundary.
   */
  async isSuperAdminActor(actorId: string): Promise<boolean> {
    const actor = await this.prisma.orm.public.User.where({ id: actorId })
      .select('isSuperAdmin')
      .first();
    return actor?.isSuperAdmin === true;
  }
}
