import { Permission } from '@claw/shared-types';
import { vi } from 'vitest';

import { PERMISSIONS_KEY } from '../../../../app/decorators/permissions.decorator';
import { ROLES_KEY } from '../../../../app/decorators/roles.decorator';
import { UserRole } from '../../../../common/enums';
import { AdminSystemSettingController } from '../admin-system-setting.controller';

describe('AdminSystemSettingController', () => {
  const settings = { set: vi.fn(), list: vi.fn(), find: vi.fn() };
  const audit = { recordChange: vi.fn() };
  const controller = new AdminSystemSettingController(settings as never, audit as never);
  const actor = { id: 'admin-1' } as never;

  beforeEach(() => vi.clearAllMocks());

  it('saves a setting and audits it with the acting admin', async () => {
    settings.set.mockResolvedValue({ key: 'deep_research.public', value: 'true' });
    await controller.set(actor, { key: 'deep_research.public' }, { value: 'true' });
    expect(settings.set).toHaveBeenCalledWith('deep_research.public', 'true');
    expect(audit.recordChange).toHaveBeenCalledWith('admin-1', 'deep_research.public', 'true');
  });

  it('does not audit a write that failed', async () => {
    settings.set.mockRejectedValue(new Error('refused'));
    await expect(
      controller.set(actor, { key: 'deep_research.public' }, { value: 'true' }),
    ).rejects.toThrow('refused');
    expect(audit.recordChange).not.toHaveBeenCalled();
  });

  it('keeps writing behind ADMIN_CREDIT_MANAGE and the admin role, reading behind ADMIN_SYSTEM_VIEW', () => {
    expect(Reflect.getMetadata(ROLES_KEY, AdminSystemSettingController)).toEqual([UserRole.ADMIN]);
    expect(
      Reflect.getMetadata(PERMISSIONS_KEY, AdminSystemSettingController.prototype.set),
    ).toEqual([Permission.ADMIN_CREDIT_MANAGE]);
    expect(
      Reflect.getMetadata(PERMISSIONS_KEY, AdminSystemSettingController.prototype.list),
    ).toEqual([Permission.ADMIN_SYSTEM_VIEW]);
  });
});
