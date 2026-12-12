import { Permission } from '@claw/shared-types';

import { UserRole } from '../../../../common/enums';
import { toSettingActor } from '../tunable-setting-actor.utility';

describe('toSettingActor', () => {
  it('lets an ADMIN edit and gives it both settings permissions', () => {
    expect(toSettingActor({ id: 'a1', role: UserRole.ADMIN })).toEqual({
      id: 'a1',
      canEdit: true,
      permissions: [Permission.ADMIN_SYSTEM_VIEW, Permission.ADMIN_SETTINGS_MANAGE],
    });
  });

  it.each([UserRole.OPERATOR, UserRole.VIEWER])(
    'gives %s nothing, whatever the token claims',
    (role) => {
      expect(toSettingActor({ id: 'u1', role })).toEqual({
        id: 'u1',
        canEdit: false,
        permissions: [],
      });
    },
  );
});
