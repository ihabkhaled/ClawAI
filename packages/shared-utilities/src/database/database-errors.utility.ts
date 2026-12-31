/** PostgreSQL error codes the services react to: https://www.postgresql.org/docs/16/errcodes-appendix.html */
export const SQL_STATE = {
  UNIQUE_VIOLATION: '23505',
  FOREIGN_KEY_VIOLATION: '23503',
  SERIALIZATION_FAILURE: '40001',
  DEADLOCK_DETECTED: '40P01',
  LOCK_NOT_AVAILABLE: '55P03',
} as const;

/** How far an error's `cause` chain is followed: a commit failure wraps the database's own error. */
const MAX_CAUSE_DEPTH = 5; // invariant(security): a cause chain can point back at itself, so the walk must end.

/** An update or delete by id found no row. Prisma 8 answers `null` there; the services treat it as an error. */
export class RecordNotFoundError extends Error {
  constructor(readonly model: string) {
    super(`No ${model} record matches the filter`);
    this.name = 'RecordNotFoundError';
  }
}

/** The row, or `RecordNotFoundError` when `updateFirst` or `deleteFirst` matched nothing. */
export function requireRow<Row>(row: Row | null, model: string): Row {
  if (row === null) {
    throw new RecordNotFoundError(model);
  }
  return row;
}

/** The database error in `error` or its causes that has a PostgreSQL code, or `undefined`. */
export function findDatabaseError(
  error: unknown,
): { sqlState: string; constraint?: string } | undefined {
  let current = error;
  for (let depth = 0; depth < MAX_CAUSE_DEPTH; depth += 1) {
    if (typeof current !== 'object' || current === null) {
      return undefined;
    }
    if ('sqlState' in current && typeof current.sqlState === 'string') {
      const { sqlState } = current;
      return 'constraint' in current && typeof current.constraint === 'string'
        ? { sqlState, constraint: current.constraint }
        : { sqlState };
    }
    current = 'cause' in current ? current.cause : undefined;
  }
  return undefined;
}

/** A unique index refused the write. With `constraint`, only that index counts. */
export function isUniqueViolation(error: unknown, constraint?: string): boolean {
  const found = findDatabaseError(error);
  return (
    found?.sqlState === SQL_STATE.UNIQUE_VIOLATION &&
    (constraint === undefined || found.constraint === constraint)
  );
}

export function isForeignKeyViolation(error: unknown): boolean {
  return findDatabaseError(error)?.sqlState === SQL_STATE.FOREIGN_KEY_VIOLATION;
}

/** PostgreSQL gave this transaction up for another one: the caller may run it again. */
export function isTransactionConflict(error: unknown): boolean {
  const state = findDatabaseError(error)?.sqlState;
  return state === SQL_STATE.SERIALIZATION_FAILURE || state === SQL_STATE.DEADLOCK_DETECTED;
}
