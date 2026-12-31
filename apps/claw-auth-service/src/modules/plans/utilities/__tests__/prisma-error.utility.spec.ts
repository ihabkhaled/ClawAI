import { describe, expect, it } from 'vitest';

import { resolveUserSortField } from '../../../users/utilities/user-sort.utility';
import { isUniqueViolationOnUser } from '../prisma-error.utility';

const pgError = (code: string, constraint?: string): Error =>
  Object.assign(new Error('db'), { sqlState: code, constraint });

describe('isUniqueViolationOnUser', () => {
  it('is true only for a unique violation on the user column or on no named constraint', () => {
    expect(isUniqueViolationOnUser(pgError('23505', 'plan_trial_redemptions_user_id_key'))).toBe(
      true,
    );
    expect(isUniqueViolationOnUser(pgError('23505'))).toBe(true);
    expect(isUniqueViolationOnUser(pgError('23505', 'plans_slug_key'))).toBe(false);
    expect(isUniqueViolationOnUser(pgError('23503'))).toBe(false);
  });
});

describe('resolveUserSortField', () => {
  it('defaults to createdAt and refuses a column outside the list', () => {
    expect(resolveUserSortField(undefined)).toBe('createdAt');
    expect(() => resolveUserSortField('passwordHash')).toThrow('passwordHash');
  });
});
