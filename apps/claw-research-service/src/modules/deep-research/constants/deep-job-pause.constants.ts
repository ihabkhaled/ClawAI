import { sqlFragment } from '../utilities/deep-sql.utility';

/** The database's clock as the timestamp columns hold it: every replica compares a deadline with the same one. */
export const DB_NOW_SQL = sqlFragment`(now() AT TIME ZONE 'UTC')`;

/** The pause is over. The time it took does not count against the job's lifetime. */
export const PAUSE_OVER_SQL = sqlFragment`"expiresAt" = "expiresAt" + (${DB_NOW_SQL} - COALESCE("pausedAt", ${DB_NOW_SQL})),
  "pausedAt" = NULL, "decisionDeadlineAt" = NULL, "pauseReason" = NULL`;
