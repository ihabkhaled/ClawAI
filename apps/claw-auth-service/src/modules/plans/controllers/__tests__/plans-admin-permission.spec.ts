// Every plan admin route needs the ADMIN role AND ADMIN_PLANS_MANAGE, through the real guard.
import { vi } from 'vitest';
import type { ExecutionContext, RequestMethod } from '@nestjs/common';
import { METHOD_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { Permission } from '@claw/shared-types';
import { RolesGuard } from '../../../../app/guards/roles.guard';
import { UserRole } from '../../../../common/enums';
import { ALL_PERMISSIONS } from '../../../../common/constants/rbac.constants';
import { PlansController } from '../plans.controller';

const handlers = Object.getOwnPropertyNames(PlansController.prototype)
  .map((name) => Reflect.get(PlansController.prototype, name) as () => void)
  .filter(
    (handler) =>
      (Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod | undefined) !== undefined,
  );

function contextFor(handler: () => void, role: UserRole): ExecutionContext {
  return {
    getHandler: () => handler,
    getClass: () => PlansController,
    switchToHttp: () => ({ getRequest: () => ({ user: { id: 'u1', role } }) }),
  } as never;
}

describe('PlansController permissions', () => {
  const resolvePermissionsForRequest = vi.fn();
  const guard = new RolesGuard(new Reflector(), { resolvePermissionsForRequest } as never);

  it('finds the plan routes', () => {
    expect(handlers.length).toBeGreaterThan(15);
  });

  it('lets an administrator on the seeded ADMIN role through every route', async () => {
    resolvePermissionsForRequest.mockResolvedValue(ALL_PERMISSIONS);
    for (const handler of handlers) {
      await expect(guard.canActivate(contextFor(handler, UserRole.ADMIN))).resolves.toBe(true);
    }
  });

  it('refuses an administrator whose role lost ADMIN_PLANS_MANAGE', async () => {
    resolvePermissionsForRequest.mockResolvedValue(
      ALL_PERMISSIONS.filter((p) => p !== Permission.ADMIN_PLANS_MANAGE),
    );
    for (const handler of handlers) {
      await expect(guard.canActivate(contextFor(handler, UserRole.ADMIN))).resolves.toBe(false);
    }
  });

  it('refuses a user who has the permission but not the ADMIN role', async () => {
    resolvePermissionsForRequest.mockResolvedValue([Permission.ADMIN_PLANS_MANAGE]);
    for (const handler of handlers) {
      await expect(guard.canActivate(contextFor(handler, UserRole.USER))).resolves.toBe(false);
    }
  });
});
