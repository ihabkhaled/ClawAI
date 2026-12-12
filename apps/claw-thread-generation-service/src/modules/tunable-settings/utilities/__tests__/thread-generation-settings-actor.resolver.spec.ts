import { Permission, UserRole } from '@claw/shared-types';

import { ThreadGenerationSettingsActorResolver } from '../thread-generation-settings-actor.resolver';

describe('ThreadGenerationSettingsActorResolver', () => {
  const resolver = new ThreadGenerationSettingsActorResolver();

  it('gives an ADMIN both settings permissions and the right to edit', async () => {
    await expect(resolver.resolve({ id: 'admin-1', role: UserRole.ADMIN })).resolves.toEqual({
      id: 'admin-1',
      canEdit: true,
      permissions: [Permission.ADMIN_SYSTEM_VIEW, Permission.ADMIN_SETTINGS_MANAGE],
    });
  });

  it('gives a USER nothing', async () => {
    await expect(resolver.resolve({ id: 'user-1', role: UserRole.USER })).resolves.toEqual({
      id: 'user-1',
      canEdit: false,
      permissions: [],
    });
  });

  it('gives a caller with no role nothing', async () => {
    await expect(resolver.resolve({ id: 'user-2' })).resolves.toEqual({
      id: 'user-2',
      canEdit: false,
      permissions: [],
    });
  });
});
