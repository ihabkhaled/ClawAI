import { describe, expect, it } from 'vitest';

import {
  findDatabaseError,
  isForeignKeyViolation,
  isTransactionConflict,
  isUniqueViolation,
  RecordNotFoundError,
  requireRow,
  SQL_STATE,
} from '../database-errors.utility';

/** `error` wrapped `depth` times in a `cause`. */
function wrap(error: unknown, depth: number): unknown {
  let current = error;
  for (let level = 0; level < depth; level += 1) {
    current = { cause: current };
  }
  return current;
}

describe('requireRow', () => {
  it('answers the row it was given', () => {
    const row = { id: 'a' };

    expect(requireRow(row, 'User')).toBe(row);
  });

  it('throws RecordNotFoundError naming the model when nothing matched', () => {
    expect(() => requireRow(null, 'User')).toThrow(RecordNotFoundError);
    expect(() => requireRow(null, 'User')).toThrow('No User record matches the filter');
  });

  it('keeps the model and the name on the error', () => {
    const error = new RecordNotFoundError('File');

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('RecordNotFoundError');
    expect(error.model).toBe('File');
  });
});

describe('findDatabaseError', () => {
  it('reads the code and the constraint', () => {
    expect(findDatabaseError({ sqlState: '23505', constraint: 'user_email_key' })).toEqual({
      sqlState: '23505',
      constraint: 'user_email_key',
    });
  });

  it('leaves the constraint out when there is none or it is not text', () => {
    expect(findDatabaseError({ sqlState: '40001' })).toStrictEqual({ sqlState: '40001' });
    expect(findDatabaseError({ sqlState: '40001', constraint: 7 })).toStrictEqual({
      sqlState: '40001',
    });
  });

  it('follows the cause chain, also past a code that is not text', () => {
    expect(findDatabaseError({ sqlState: 1, cause: { sqlState: '55P03' } })).toStrictEqual({
      sqlState: SQL_STATE.LOCK_NOT_AVAILABLE,
    });
  });

  it('stops after five links, so a cycle ends', () => {
    expect(findDatabaseError(wrap({ sqlState: '23505' }, 4))).toBeDefined();
    expect(findDatabaseError(wrap({ sqlState: '23505' }, 5))).toBeUndefined();

    const cycle: { cause?: unknown } = {};
    cycle.cause = cycle;

    expect(findDatabaseError(cycle)).toBeUndefined();
  });

  it.each([null, undefined, 'text', 5, new Error('plain'), {}])(
    'answers nothing for %j',
    (value) => {
      expect(findDatabaseError(value)).toBeUndefined();
    },
  );
});

describe('isUniqueViolation', () => {
  const duplicate = { cause: { sqlState: '23505', constraint: 'user_email_key' } };

  it('is true for any unique index without a constraint', () => {
    expect(isUniqueViolation(duplicate)).toBe(true);
  });

  it('counts only the named index when one is given', () => {
    expect(isUniqueViolation(duplicate, 'user_email_key')).toBe(true);
    expect(isUniqueViolation(duplicate, 'user_name_key')).toBe(false);
    expect(isUniqueViolation({ sqlState: '23505' }, 'user_email_key')).toBe(false);
  });

  it('is false for another code or a plain error', () => {
    expect(isUniqueViolation({ sqlState: '23503' })).toBe(false);
    expect(isUniqueViolation(new Error('x'))).toBe(false);
  });
});

describe('isForeignKeyViolation', () => {
  it('is true only for 23503', () => {
    expect(isForeignKeyViolation({ sqlState: '23503' })).toBe(true);
    expect(isForeignKeyViolation({ sqlState: '23505' })).toBe(false);
    expect(isForeignKeyViolation(null)).toBe(false);
  });
});

describe('isTransactionConflict', () => {
  it('is true for a serialization failure and for a deadlock', () => {
    expect(isTransactionConflict({ sqlState: '40001' })).toBe(true);
    expect(isTransactionConflict({ cause: { sqlState: '40P01' } })).toBe(true);
  });

  it('is false for anything else', () => {
    expect(isTransactionConflict({ sqlState: '55P03' })).toBe(false);
    expect(isTransactionConflict(new Error('x'))).toBe(false);
  });
});
