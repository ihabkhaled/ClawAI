// invariant(wire): default page size of the own-data and admin lists
export const INCIDENT_PAGE_DEFAULT = 25;
// invariant(security): the most rows one list call may return
export const INCIDENT_PAGE_MAX = 100;
// invariant(db-column): size of incident_audit.reason
export const INCIDENT_REASON_MAX_LENGTH = 500;
// invariant(security): a reason must say something; shorter text is refused
export const INCIDENT_REASON_MIN_LENGTH = 10;
