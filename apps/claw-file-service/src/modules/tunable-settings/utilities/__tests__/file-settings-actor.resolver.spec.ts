import { Permission } from '@claw/shared-types';

import { UserRole } from '../../../../common/enums';
import { FileSettingsActorResolver } from '../file-settings-actor.resolver';

describe('FileSettingsActorResolver', () => {
  const resolver = new FileSettingsActorResolver();

  it('gives an admin both settings permissions and the right to edit', async () => {
    await expect(resolver.resolve({ id: 'admin-1', role: UserRole.ADMIN })).resolves.toEqual({
      id: 'admin-1',
      canEdit: true,
      permissions: [Permission.ADMIN_SYSTEM_VIEW, Permission.ADMIN_SETTINGS_MANAGE],
    });
  });

  it.each([UserRole.OPERATOR, UserRole.VIEWER, undefined, 'unknown'])(
    'gives role %s nothing',
    async (role) => {
      await expect(resolver.resolve({ id: 'user-1', role })).resolves.toEqual({
        id: 'user-1',
        canEdit: false,
        permissions: [],
      });
    },
  );
});
