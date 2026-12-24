import 'reflect-metadata';
import { RolesGuard } from '@claw/shared-auth';
import { REQUIRE_PERMISSIONS_KEY } from '@claw/shared-entitlements';
import { Permission, UserRole } from '@claw/shared-types';
import { Reflector } from '@nestjs/core';

import {
  incidentAdminListSchema,
  releaseQuarantineSchema,
  updateIncidentConfigSchema,
} from '../../incidents/dto/incident-admin.dto';
import { IncidentAdminController } from '../controllers/incident-admin.controller';

const ROUTES = Object.getOwnPropertyNames(IncidentAdminController.prototype).filter(
  (name) => name !== 'constructor',
);
const handlerOf = (name: string): object =>
  Object.getOwnPropertyDescriptor(IncidentAdminController.prototype, name)?.value as object;

/** What the real global RolesGuard answers for a route and a caller. */
function allows(name: string, user: { id: string; role: UserRole } | undefined): boolean {
  const context = {
    getHandler: () => handlerOf(name),
    getClass: () => IncidentAdminController,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  };
  return new RolesGuard(new Reflector()).canActivate(context as never);
}

describe('IncidentAdminController access', () => {
  it.each(ROUTES)('%s refuses everyone but an admin', (name) => {
    for (const role of Object.values(UserRole)) {
      expect(allows(name, { id: 'user-b', role })).toBe(role === UserRole.ADMIN);
    }
    expect(allows(name, undefined)).toBe(false);
  });

  it('asks the write permission for every change and the read permission for the rest', () => {
    const writes = ['updateConfig', 'releaseQuarantined', 'reviewFixRequest'];
    expect(ROUTES).toEqual(expect.arrayContaining(writes));
    for (const name of ROUTES) {
      const required: unknown =
        Reflect.getMetadata(REQUIRE_PERMISSIONS_KEY, handlerOf(name)) ??
        Reflect.getMetadata(REQUIRE_PERMISSIONS_KEY, IncidentAdminController);
      expect([name, required]).toEqual([
        name,
        [writes.includes(name) ? Permission.ADMIN_SETTINGS_MANAGE : Permission.ADMIN_SYSTEM_VIEW],
      ]);
    }
  });
});

describe('IncidentAdminController input', () => {
  it('takes the actor from the token', async () => {
    const admin = { updateConfig: vi.fn().mockResolvedValue({}) };
    const quarantine = { release: vi.fn().mockResolvedValue({}) };
    const controller = new IncidentAdminController(
      admin as never,
      quarantine as never,
      {} as never,
    );
    const user = { id: 'admin-1' } as never;
    const body = {
      key: 'ingest',
      value: 'ON',
      expectedVersion: 0,
      reason: 'first cohort starts today',
    } as never;

    await controller.updateConfig(user, body);
    await controller.releaseQuarantined(user, 'event-1', { reason: 'checked by hand' });

    expect(admin.updateConfig).toHaveBeenCalledWith('admin-1', body);
    expect(quarantine.release).toHaveBeenCalledWith('admin-1', 'event-1', 'checked by hand');
  });

  const valid = { key: 'ingest', value: 'ON', expectedVersion: 0, reason: 'a long enough reason' };

  it('accepts a complete config change', () => {
    expect(updateIncidentConfigSchema.safeParse(valid).success).toBe(true);
  });

  it.each([
    ['no reason', { ...valid, reason: undefined }],
    ['an unknown switch', { ...valid, key: 'root' }],
    ['a value that is no switch', { ...valid, value: 'yes' }],
    ['an actor', { ...valid, actorId: 'someone-else' }],
  ])('refuses a config change with %s', (_name, body) => {
    expect(updateIncidentConfigSchema.safeParse(body).success).toBe(false);
  });

  it('needs a real reason to release, and refuses unknown list filters', () => {
    expect(releaseQuarantineSchema.safeParse({ reason: ' '.repeat(20) }).success).toBe(false);
    expect(incidentAdminListSchema.safeParse({ state: 'RELEASED' }).success).toBe(false);
  });
});
