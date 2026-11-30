/**
 * Patterns auth-service publishes when someone's authority changes. The same strings live in
 * claw-auth-service `modules/roles/constants/rbac-audit.constants.ts`.
 */
export const RBAC_ROLE_ASSIGNED_EVENT = 'rbac.role_assigned';
export const RBAC_ROLE_PERMISSIONS_CHANGED_EVENT = 'rbac.role_permissions_changed';

export const RBAC_AUDIT_ACTIONS = {
  ROLE_ASSIGNED: 'USER_ROLE_ASSIGNED',
  PERMISSIONS_CHANGED: 'ROLE_PERMISSIONS_CHANGED',
} as const;

/** The only fields copied into `details`: ids, role slugs and permission names, never an email. */
export const RBAC_ROLE_ASSIGNED_DETAIL_KEYS = ['change', 'before', 'after', 'at'] as const;
export const RBAC_PERMISSIONS_DETAIL_KEYS = [
  'change',
  'roleSlug',
  'before',
  'after',
  'added',
  'removed',
  'affectedUserCount',
  'at',
] as const;
