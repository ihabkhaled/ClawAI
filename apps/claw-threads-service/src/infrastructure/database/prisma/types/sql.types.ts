import type { EMPTY_SQL } from '../constants/sql.constants';

/** A piece of SQL to put inside another template. The declared type is never read. */
export type SqlFragment = typeof EMPTY_SQL;
