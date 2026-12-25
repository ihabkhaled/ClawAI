import type { INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { Permission } from '@claw/shared-types';
import { vi } from 'vitest';

import { AuthGuard } from '../../../../app/guards/auth.guard';
import { RolesGuard } from '../../../../app/guards/roles.guard';
import { UserRole } from '../../../../common/enums';
import { RolesService } from '../../../roles/services/roles.service';
import { AdminUsageAnalyticsService } from '../../services/admin-usage-analytics.service';
import { AdminUserPlanService } from '../../services/admin-user-plan.service';
import { AdminUserStatisticsService } from '../../services/admin-user-statistics.service';
import { AdminUserStatisticsController } from '../admin-user-statistics.controller';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ JWT_SECRET: 'test-secret' }) },
}));

// The token itself is not under test: the bearer value names the caller's role.
vi.mock('@common/utilities', () => ({
  verifyAccessToken: (token: string) => ({ sub: 'caller', email: 'c@x.test', role: token }),
}));

// The money figures are the operator's: the whole guard chain is exercised over HTTP.
describe('GET admin/users/:userId/usage-statistics access', () => {
  const statistics = { getUsageForUser: vi.fn() };
  const roles = { resolvePermissionsForRequest: vi.fn() };
  let app: INestApplication;
  let url: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [AdminUserStatisticsController],
      providers: [
        { provide: AdminUserStatisticsService, useValue: statistics },
        { provide: AdminUserPlanService, useValue: {} },
        { provide: AdminUsageAnalyticsService, useValue: {} },
        { provide: RolesService, useValue: roles },
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
      ],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.listen(0, '127.0.0.1');
    url = `${await app.getUrl()}/admin/users/u1/usage-statistics`;
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    roles.resolvePermissionsForRequest.mockResolvedValue([Permission.ADMIN_USAGE_VIEW]);
    statistics.getUsageForUser.mockResolvedValue({
      providerCost: { spentMicroUsd: '123456789', ceilingMicroUsd: '987654321', planName: 'Pro' },
    });
  });

  const get = (role?: string): Promise<Response> =>
    fetch(url, role ? { headers: { Authorization: `Bearer ${role}` } } : {});

  it('refuses a normal user, even one who somehow holds the permission', async () => {
    const response = await get(UserRole.USER);
    const body = await response.text();

    expect(response.status).toBe(403);
    expect(body).not.toMatch(/123456789|987654321|providerCost/);
    expect(statistics.getUsageForUser).not.toHaveBeenCalled();
  });

  it('refuses a caller with no token', async () => {
    const response = await get();

    expect(response.status).toBe(401);
    expect(statistics.getUsageForUser).not.toHaveBeenCalled();
  });

  it('refuses an administrator without the usage permission', async () => {
    roles.resolvePermissionsForRequest.mockResolvedValue([]);

    const response = await get(UserRole.ADMIN);

    expect(response.status).toBe(403);
    expect(statistics.getUsageForUser).not.toHaveBeenCalled();
  });

  it('answers an administrator with both numbers', async () => {
    const response = await get(UserRole.ADMIN);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      providerCost: { spentMicroUsd: '123456789', ceilingMicroUsd: '987654321' },
    });
  });
});
