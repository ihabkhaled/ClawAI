/** Every action written to `incident_audit`. */
export enum IncidentAuditAction {
  CONFIG_CHANGED = 'CONFIG_CHANGED',
  KEY_REGISTERED = 'KEY_REGISTERED',
  KEY_ROTATED = 'KEY_ROTATED',
  KEY_REVOKED = 'KEY_REVOKED',
  OWN_DATA_DELETED = 'OWN_DATA_DELETED',
  INCIDENTS_LISTED = 'INCIDENTS_LISTED',
  INCIDENT_READ = 'INCIDENT_READ',
  QUARANTINE_LISTED = 'QUARANTINE_LISTED',
  QUARANTINE_READ = 'QUARANTINE_READ',
  QUARANTINE_RELEASED = 'QUARANTINE_RELEASED',
  AUDIT_LISTED = 'AUDIT_LISTED',
  /** A signed-in account that is not an admin (or lacks the permission) called an admin route and was refused. */
  ADMIN_DENIED = 'ADMIN_DENIED',
}
