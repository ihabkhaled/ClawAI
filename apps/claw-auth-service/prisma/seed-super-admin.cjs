'use strict';

/**
 * Reconcile the configured administrator with the immutable super-admin role.
 * Returns true when an existing account handled the bootstrap, otherwise false
 * so the caller can create the first administrator.
 */
async function reconcileExistingSuperAdmin({ db, adminEmail, adminRoleId, verifiedAt }) {
  const existingAdmin = await db.orm.public.User.where({ email: adminEmail }).first();
  const existingSuperAdmin = await db.orm.public.User.where({ isSuperAdmin: true }).first();

  if (existingSuperAdmin && existingSuperAdmin.id !== existingAdmin?.id) {
    return true;
  }

  if (!existingAdmin) {
    return false;
  }

  await db.orm.public.User.where({ id: existingAdmin.id }).updateFirst({
    role: 'ADMIN',
    roleId: adminRoleId,
    status: 'ACTIVE',
    isSuperAdmin: true,
    firstName: existingAdmin.firstName ?? 'Claw',
    lastName: existingAdmin.lastName ?? 'Administrator',
    emailVerifiedAt: existingAdmin.emailVerifiedAt ?? verifiedAt,
  });
  return true;
}

module.exports = { reconcileExistingSuperAdmin };
