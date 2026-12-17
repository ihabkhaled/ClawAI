import {
  type CanActivate,
  type ExecutionContext,
  type INestApplication,
  Module,
} from '@nestjs/common';
import { APP_FILTER, APP_GUARD, Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { RolesGuard } from '@claw/shared-auth';
import { ENTITLEMENTS_ADAPTER, PermissionGuard } from '@claw/shared-entitlements';
import { Permission } from '@claw/shared-types';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { GlobalExceptionFilter } from '../../../app/filters/global-exception.filter';
import { DeepResearchDashboardController } from '../controllers/deep-research-dashboard.controller';
import { DeepDashboardService } from '../services/deep-dashboard.service';

/** The dashboard routes through a real HTTP app: role and permission guards, query validation and the filter. */

const adapter = { getEntitlements: vi.fn() };
const dashboard = { overview: vi.fn(), listJobs: vi.fn() };

/** Stands in for the JWT guard: `Bearer <user id>:<role>`; no header, no user. */
class FakeUserGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{
      headers: Record<string, string | undefined>;
      user?: { id: string; role: string };
    }>();
    const token = request.headers['authorization']?.slice('Bearer '.length);
    if (token !== undefined) {
      const [id = '', role = ''] = token.split(':');
      request.user = { id, role };
    }
    return true;
  }
}

@Module({
  controllers: [DeepResearchDashboardController],
  providers: [
    { provide: DeepDashboardService, useValue: dashboard },
    { provide: ENTITLEMENTS_ADAPTER, useValue: adapter },
    Reflector,
    { provide: APP_GUARD, useClass: FakeUserGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useClass: PermissionGuard },
    { provide: APP_FILTER, useClass: GlobalExceptionFilter },
  ],
})
class DashboardTestModule {}

const grant = (permissions: Permission[]): void => {
  adapter.getEntitlements.mockResolvedValue({
    userId: 'u',
    isAdmin: false,
    permissions,
    plan: { slug: 'pro', featureGates: { allowResearchMode: true } },
  });
};

describe('Deep research admin dashboard routes', () => {
  let app: INestApplication;
  let base = '';

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [DashboardTestModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.listen(0, '127.0.0.1');
    base = await app.getUrl();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    grant([Permission.RESEARCH_PROVIDERS_MANAGE]);
    dashboard.overview.mockResolvedValue({ windowDays: 7 });
    dashboard.listJobs.mockResolvedValue({ data: [], meta: {} });
  });

  const get = async (path: string, user?: string): Promise<number> => {
    const response = await fetch(`${base}${path}`, {
      headers: user === undefined ? {} : { authorization: `Bearer ${user}` },
    });
    return response.status;
  };

  it.each(['/research/deep/admin/dashboard', '/research/deep/admin/jobs'])(
    'refuses %s to a normal user (even one holding the permission) and to a request with no token',
    async (path) => {
      expect(await get(path, 'someone:USER')).toBe(403);
      expect(await get(path)).toBe(403);
      expect(dashboard.overview).not.toHaveBeenCalled();
      expect(dashboard.listJobs).not.toHaveBeenCalled();
    },
  );

  it('answers an admin and defaults the window and the page', async () => {
    expect(await get('/research/deep/admin/dashboard', 'boss:ADMIN')).toBe(200);
    expect(dashboard.overview).toHaveBeenCalledWith({ days: 7 });
    expect(await get('/research/deep/admin/jobs', 'boss:ADMIN')).toBe(200);
    expect(dashboard.listJobs).toHaveBeenCalledWith({ page: 1, limit: 25 });
  });

  it('passes a valid filter set through', async () => {
    const path =
      '/research/deep/admin/jobs?page=3&limit=100&status=FAILED&plan=pro&q=job-1&from=2026-12-01';
    expect(await get(path, 'boss:ADMIN')).toBe(200);
    expect(dashboard.listJobs).toHaveBeenCalledWith(
      expect.objectContaining({
        page: 3,
        limit: 100,
        status: 'FAILED',
        plan: 'pro',
        q: 'job-1',
        from: new Date('2026-12-01'),
      }),
    );
  });

  it.each([
    '/research/deep/admin/jobs?limit=7',
    '/research/deep/admin/jobs?limit=1000',
    '/research/deep/admin/jobs?page=0',
    '/research/deep/admin/jobs?page=1001',
    '/research/deep/admin/jobs?page=abc',
    '/research/deep/admin/jobs?status=NOPE',
    '/research/deep/admin/jobs?plan=Bad%20Plan',
    '/research/deep/admin/jobs?from=not-a-date',
    `/research/deep/admin/jobs?q=${'x'.repeat(65)}`,
    '/research/deep/admin/jobs?sort=topic',
    '/research/deep/admin/jobs?topic=anything',
    '/research/deep/admin/dashboard?days=3',
    '/research/deep/admin/dashboard?days=365',
    '/research/deep/admin/dashboard?days=-1',
  ])('refuses %s with a 400 and reads nothing', async (path) => {
    expect(await get(path, 'boss:ADMIN')).toBe(400);
    expect(dashboard.overview).not.toHaveBeenCalled();
    expect(dashboard.listJobs).not.toHaveBeenCalled();
  });
});
