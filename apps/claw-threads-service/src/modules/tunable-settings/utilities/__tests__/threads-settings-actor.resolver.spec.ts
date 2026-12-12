import { Permission, UserRole } from '@claw/shared-types';

import { ThreadsSettingsActorResolver } from '../threads-settings-actor.resolver';

describe('ThreadsSettingsActorResolver', () => {
  const resolver = new ThreadsSettingsActorResolver();

  it('lets an ADMIN edit and gives it both settings permissions', async () => {
    await expect(resolver.resolve({ id: 'a1', role: UserRole.ADMIN })).resolves.toEqual({
      id: 'a1',
      canEdit: true,
      permissions: [Permission.ADMIN_SYSTEM_VIEW, Permission.ADMIN_SETTINGS_MANAGE],
    });
  });

  it('gives any other role nothing, whatever the token claims', async () => {
    await expect(resolver.resolve({ id: 'u1', role: UserRole.USER })).resolves.toEqual({
      id: 'u1',
      canEdit: false,
      permissions: [],
    });
    await expect(resolver.resolve({ id: 'u2' })).resolves.toMatchObject({ canEdit: false });
  });
});
