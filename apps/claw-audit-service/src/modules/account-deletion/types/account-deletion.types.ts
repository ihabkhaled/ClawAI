export type AccountDeletionCounts = {
  feedbackTicketsDeleted: number;
  feedbackStaffEntriesAnonymised: number;
  auditRowsAnonymised: number;
  usageRowsAnonymised: number;
};

/** The parts of an audit row the scrub reads. */
export type AuditRowSnapshot = {
  _id: unknown;
  userId?: string;
  entityId?: string;
  ipAddress?: string;
  details?: Record<string, unknown>;
};

/** A Mongo update for one audit row. */
export type AuditRowUpdate = {
  $set?: Record<string, unknown>;
  $unset?: Record<string, ''>;
};

/** One value after the scrub, and whether the scrub changed it. */
export type ScrubResult = { value: unknown; changed: boolean };
