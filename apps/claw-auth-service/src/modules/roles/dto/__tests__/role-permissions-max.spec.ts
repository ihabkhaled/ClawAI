import { Permission } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { createRoleSchema } from '../create-role.dto';
import { setPermissionsSchema } from '../set-permissions.dto';

// The cap used to be a fixed 100 while the catalogue held 98: two more permissions and saving a
// role that holds every permission would have failed.
describe('role permission lists', () => {
  const every = Object.values(Permission);

  it('accept a role that holds every permission', () => {
    expect(setPermissionsSchema.safeParse({ permissions: every }).success).toBe(true);
    expect(
      createRoleSchema.safeParse({ slug: 'ALL_OF_THEM', name: 'All', permissions: every }).success,
    ).toBe(true);
  });

  it('refuse a list longer than the catalogue', () => {
    const tooMany = [...every, every[0]];
    expect(setPermissionsSchema.safeParse({ permissions: tooMany }).success).toBe(false);
  });
});
