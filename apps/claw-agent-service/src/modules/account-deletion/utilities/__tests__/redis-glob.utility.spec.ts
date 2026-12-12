import { escapeRedisGlob } from '../redis-glob.utility';

describe('escapeRedisGlob', () => {
  it('leaves an ordinary id alone', () => {
    expect(escapeRedisGlob('cm1x2y3-user_9')).toBe('cm1x2y3-user_9');
  });

  it('escapes every glob character so the pattern cannot reach another user', () => {
    expect(escapeRedisGlob('a*b?c[d]e\\f')).toBe('a\\*b\\?c\\[d\\]e\\\\f');
  });
});
