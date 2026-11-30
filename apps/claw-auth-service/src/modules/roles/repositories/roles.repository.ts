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
    return this.prisma.role.findMany({
      include: { permissions: { select: { permission: true } } },
      orderBy: { createdAt: 'asc' },
    });
  }

  async findById(id: string): Promise<(Role & { permissions: { permission: string }[] }) | null> {
    return this.prisma.role.findUnique({
      where: { id },
      include: { permissions: { select: { permission: true } } },
    });
  }

  async findBySlug(
    slug: string,
  ): Promise<(Role & { permissions: { permission: string }[] }) | null> {
    return this.prisma.role.findUnique({
      where: { slug },
      include: { permissions: { select: { permission: true } } },
    });
  }

  async create(data: CreateRoleData): Promise<Role & { permissions: { permission: string }[] }> {
    return this.prisma.role.create({
      data: {
        slug: data.slug,
        name: data.name,
        description: data.description,
        isAssignable: data.isAssignable,
        isSystem: false,
        permissions: { create: data.permissions.map((permission) => ({ permission })) },
      },
      include: { permissions: { select: { permission: true } } },
    });
  }

  async update(
    id: string,
    data: UpdateRoleData,
  ): Promise<Role & { permissions: { permission: string }[] }> {
    return this.prisma.role.update({
      where: { id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.description !== undefined ? { description: data.description } : {}),
        ...(data.isAssignable !== undefined ? { isAssignable: data.isAssignable } : {}),
      },
      include: { permissions: { select: { permission: true } } },
    });
  }

  /**
   * Deletes the role only while nobody holds it. The count and the delete share a row lock that
   * every role assignment also takes: without it an assignment in between would be silently nulled
   * by the foreign key. Returns how many users still hold the role (0 means it was deleted).
   */
  async deleteUnlessAssigned(id: string): Promise<number> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "roles" WHERE "id" = ${id} FOR UPDATE`;
      const userCount = await tx.user.count({ where: { roleId: id } });
      if (userCount === 0) {
        await tx.role.delete({ where: { id } });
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
    return this.prisma.$transaction(async (tx) => {
      await lockRoleRows(tx, [id]);
      const current = await tx.role.findUnique({
        where: { id },
        include: { permissions: { select: { permission: true } } },
      });
      if (!current) {
        return null;
      }
      const before = current.permissions.map((grant) => grant.permission);
      const userCount = await tx.user.count({ where: { roleId: id } });
      await authorize({ isSystem: current.isSystem, before, userCount });
      await tx.rolePermission.deleteMany({ where: { roleId: id } });
      await tx.rolePermission.createMany({
        data: permissions.map((permission) => ({ roleId: id, permission })),
        skipDuplicates: true,
      });
      if (current.isSystem) {
        const offered = [...new Set([...current.offeredPermissions, ...before, ...permissions])];
        await tx.role.update({ where: { id }, data: { offeredPermissions: offered } });
      }
      const role = await tx.role.findUniqueOrThrow({
        where: { id },
        include: { permissions: { select: { permission: true } } },
      });
      return { role, before, userCount };
    });
  }

  /** The two role columns of one account, read fresh for a permission decision. */
  async findUserRoleFacts(userId: string): Promise<UserRoleFacts | null> {
    return this.prisma.user.findUnique({
      where: { id: userId },
      select: { role: true, roleId: true },
    });
  }

  /**
   * Reads whether an actor is the super administrator.
   *
   * Read here rather than through UsersService because UsersModule imports
   * RolesModule, so the reverse dependency would be a cycle. Same service, same
   * database, so this stays inside the ownership boundary.
   */
  async isSuperAdminActor(actorId: string): Promise<boolean> {
    const actor = await this.prisma.user.findUnique({
      where: { id: actorId },
      select: { isSuperAdmin: true },
    });
    return actor?.isSuperAdmin === true;
  }
}
