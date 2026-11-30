import type {
  SystemRoleReconcileInput,
  SystemRoleReconcilePlan,
} from '../types/permissions-seeder.types';

/**
 * What one reconcile pass does to a system role.
 *
 * Add-only mode adds a seed default only when the role has never been offered it, so an
 * administrator's removal stays and a permission new in a release is added once. Hard reconcile
 * (SEED_RECONCILE_PERMISSIONS=true) restores the seed exactly.
 *
 * Mirrored for the two plain-node seed scripts in `prisma/role-permission-reconcile.cjs`;
 * `system-role-reconcile.utility.spec.ts` runs both over the same cases.
 */
export function planSystemRoleReconcile<T extends string>(
  input: SystemRoleReconcileInput<T>,
): SystemRoleReconcilePlan<T> {
  const granted = new Set<string>(input.granted);
  const offered = new Set<string>(input.offered);
  const wanted = new Set<string>(input.wanted);
  const toAdd = input.wanted.filter(
    (permission) => !granted.has(permission) && (input.hardReconcile || !offered.has(permission)),
  );
  const toRemove = input.hardReconcile
    ? input.granted.filter((permission) => !wanted.has(permission))
    : [];
  const nextOffered = [...new Set([...input.offered, ...input.wanted])];
  return {
    toAdd,
    toRemove,
    offered: nextOffered,
    offeredChanged: nextOffered.length !== offered.size,
  };
}
