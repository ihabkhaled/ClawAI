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
async function reconcileRolePermissions(db, { roleId, wanted, hardReconcile }) {
  return db.transaction(async (tx) => {
    await tx.query(
      tx.raw.sql`SELECT "id" FROM "roles" WHERE "id" = ${roleId} FOR NO KEY UPDATE`
        .returnsRow({ id: 'pg/text@1' })
        .build(),
    );
    const role = await tx.orm.public.Role.where({ id: roleId })
      .select('offeredPermissions')
      .first();
    const existing = await tx.orm.public.RolePermission.where({ roleId })
      .select('permission')
      .all();
    const plan = planSystemRoleReconcile({
      wanted,
      granted: existing.map((grant) => grant.permission),
      offered: role?.offeredPermissions ?? [],
      hardReconcile,
    });
    if (plan.toAdd.length > 0) {
      await tx.orm.public.RolePermission.createAndCount(
        plan.toAdd.map((permission) => ({ roleId, permission })),
        { onConflict: 'skip' },
      );
    }
    if (plan.toRemove.length > 0) {
      await tx.orm.public.RolePermission.where({ roleId })
        .where((grant) => grant.permission.in(plan.toRemove))
        .deleteAndCount();
    }
    if (plan.offeredChanged) {
      await tx.orm.public.Role.where({ id: roleId }).updateFirst({
        offeredPermissions: plan.offered,
      });
    }
    return {
      added: plan.toAdd,
      removed: plan.toRemove,
      finalGrantCount: existing.length + plan.toAdd.length - plan.toRemove.length,
    };
  });
}

module.exports = { planSystemRoleReconcile, reconcileRolePermissions };
