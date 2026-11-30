/**
 * RabbitMQ patterns audit-service writes to its audit log. The same strings live in
 * claw-audit-service `modules/audits/constants/rbac-audit.constants.ts`.
 */
export const RBAC_ROLE_ASSIGNED_EVENT = 'rbac.role_assigned';
export const RBAC_ROLE_PERMISSIONS_CHANGED_EVENT = 'rbac.role_permissions_changed';
