'use strict';

// Role-permission reconciliation shared by seed.cjs and seed-permissions.cjs. Plain node, because the
// production image runs the seeds without src/. The decision mirrors
// src/modules/roles/utilities/system-role-reconcile.utility.ts (the boot reconciler); one spec runs
// both over the same cases.

/**
 * Add-only mode adds a seed default only when the role has never been offered it, so an
 * administrator's removal stays and a new permission is added once. Hard reconcile restores the seed.
 */
function planSystemRoleReconcile({ wanted, granted, offered, hardReconcile }) {
  const grantedSet = new Set(granted);
  const offeredSet = new Set(offered);
  const wantedSet = new Set(wanted);
  const toAdd = wanted.filter(
    (permission) => !grantedSet.has(permission) && (hardReconcile || !offeredSet.has(permission)),
  );
  const toRemove = hardReconcile ? granted.filter((permission) => !wantedSet.has(permission)) : [];
  const nextOffered = [...new Set([...offered, ...wanted])];
  return {
    toAdd,
    toRemove,
    offered: nextOffered,
    offeredChanged: nextOffered.length !== offeredSet.size,
  };
}

/**
 * Applies the plan to one role in one transaction. The row lock is the same one the admin
 * role-permission write takes, so a removal in flight is never read half done.
 */
async function reconcileRolePermissions(prisma, { roleId, wanted, hardReconcile }) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "roles" WHERE "id" = ${roleId} FOR NO KEY UPDATE`;
    const role = await tx.role.findUnique({
      where: { id: roleId },
      select: { offeredPermissions: true },
    });
    const existing = await tx.rolePermission.findMany({
      where: { roleId },
      select: { permission: true },
    });
    const plan = planSystemRoleReconcile({
      wanted,
      granted: existing.map((grant) => grant.permission),
      offered: role?.offeredPermissions ?? [],
      hardReconcile,
    });
    if (plan.toAdd.length > 0) {
      await tx.rolePermission.createMany({
        data: plan.toAdd.map((permission) => ({ roleId, permission })),
        skipDuplicates: true,
      });
    }
    if (plan.toRemove.length > 0) {
      await tx.rolePermission.deleteMany({
        where: { roleId, permission: { in: plan.toRemove } },
      });
    }
    if (plan.offeredChanged) {
      await tx.role.update({ where: { id: roleId }, data: { offeredPermissions: plan.offered } });
    }
    return {
      added: plan.toAdd,
      removed: plan.toRemove,
      finalGrantCount: existing.length + plan.toAdd.length - plan.toRemove.length,
    };
  });
}

module.exports = { planSystemRoleReconcile, reconcileRolePermissions };
