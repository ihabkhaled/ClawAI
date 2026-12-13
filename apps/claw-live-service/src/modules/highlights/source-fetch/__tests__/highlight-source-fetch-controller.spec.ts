import { Permission } from '@claw/shared-types';

import { HighlightSourceFetchAdminController } from '../controllers/highlight-source-fetch-admin.controller';

const USER = { id: 'admin-9' } as never;
const BODY = {
  enabled: false,
  quality: 720,
  maxAttemptsPerJob: 2,
  maxCallsPerDay: 300,
  requestTimeoutSeconds: 120,
} as const;

describe('HighlightSourceFetchAdminController', () => {
  const config = {
    view: vi.fn(async () => ({ enabled: false })),
    update: vi.fn(async () => ({ enabled: false })),
    test: vi.fn(async () => ({ status: 'OK' })),
  };
  const controller = new HighlightSourceFetchAdminController(config as never);

  it('reads the settings', async () => {
    await controller.view();

    expect(config.view).toHaveBeenCalledTimes(1);
  });

  it('writes the settings as the signed-in admin', async () => {
    await controller.update(USER, BODY);

    expect(config.update).toHaveBeenCalledWith('admin-9', BODY);
  });

  it('runs the connection test', async () => {
    await controller.test();

    expect(config.test).toHaveBeenCalledTimes(1);
  });

  it('is behind the admin Highlight permission and throttles the test route', () => {
    const proto = HighlightSourceFetchAdminController.prototype;
    const keys = Reflect.getMetadataKeys(HighlightSourceFetchAdminController);
    const permissionKey = keys.find((key) => String(key).toLowerCase().includes('permission'));

    expect(Reflect.getMetadata(permissionKey, HighlightSourceFetchAdminController)).toEqual([
      Permission.ADMIN_HIGHLIGHTS_MANAGE,
    ]);
    expect(
      Reflect.getMetadataKeys(proto.test).some((key) => String(key).startsWith('THROTTLER')),
    ).toBe(true);
  });
});
