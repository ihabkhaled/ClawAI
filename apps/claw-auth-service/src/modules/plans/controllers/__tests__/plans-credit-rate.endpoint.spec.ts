import type { INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { Permission } from '@claw/shared-types';
import { RabbitMQService, StructuredLogger } from '@claw/shared-rabbitmq';
import { type Mock, vi } from 'vitest';

import { AuthGuard } from '../../../../app/guards/auth.guard';
import { RolesGuard } from '../../../../app/guards/roles.guard';
import { UserRole } from '../../../../common/enums';
import { PlanModelAccessMode } from '../../../../generated/prisma';
import { RolesService } from '../../../roles/services/roles.service';
import { ExposedModelClient } from '../../clients/exposed-model.client';
import { PlansRepository } from '../../repositories/plans.repository';
import { PlanCatalogService } from '../../services/plan-catalog.service';
import { PlanIntervalPricingService } from '../../services/plan-interval-pricing.service';
import { PlansService } from '../../services/plans.service';
import { PlansController } from '../plans.controller';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ JWT_SECRET: 'test-secret' }) },
}));

vi.mock('@common/utilities', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  verifyAccessToken: (token: string) => ({ sub: 'admin-1', email: 'c@x.test', role: token }),
}));

const row = (over: Record<string, unknown> = {}) => ({
  id: 'plan-x',
  name: 'X',
  slug: 'x',
  dailyTokenQuota: 50_000,
  weeklyTokenQuota: null,
  monthlyTokenQuota: null,
  isDefault: false,
  isTrial: false,
  modelAccessMode: PlanModelAccessMode.ALLOW_ALL,
  allowedCostClasses: [],
  modelAccess: [],
  paygCreditPercentBps: 3000,
  createdAt: new Date(),
  updatedAt: new Date(),
  ...over,
});

// The admin plan form's "connector credit rate" through the real route: guards, validation, service, audit.
describe('PATCH admin/plans/:id paygCreditPercentBps', () => {
  const repo = { findById: vi.fn(), update: vi.fn() };
  const roles = { resolvePermissionsForRequest: vi.fn() };
  let logAction: Mock;
  let app: INestApplication;
  let url: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [PlansController],
      providers: [
        PlansService,
        { provide: PlansRepository, useValue: repo },
        { provide: ExposedModelClient, useValue: {} },
        { provide: RabbitMQService, useValue: { publish: vi.fn() } },
        { provide: PlanCatalogService, useValue: {} },
        { provide: PlanIntervalPricingService, useValue: {} },
        { provide: RolesService, useValue: roles },
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
      ],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.listen(0, '127.0.0.1');
    url = `${await app.getUrl()}/admin/plans/plan-x`;
    logAction = vi.spyOn(StructuredLogger.prototype, 'logAction').mockImplementation(() => {});
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    roles.resolvePermissionsForRequest.mockResolvedValue([Permission.ADMIN_PLANS_MANAGE]);
    repo.findById.mockResolvedValue(row());
    repo.update.mockImplementation(async (_id: string, data: Record<string, unknown>) => row(data));
  });

  const patch = (body: unknown, role: string = UserRole.ADMIN): Promise<Response> =>
    fetch(url, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${role}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

  const rateAudits = (): unknown[] =>
    logAction.mock.calls
      .map(([entry]) => entry as { action: string; metadata: unknown })
      .filter((entry) => entry.action === 'plan_credit_rate_changed')
      .map((entry) => entry.metadata);

  it('saves the rate, returns it and records who changed it', async () => {
    const response = await patch({ paygCreditPercentBps: 4500 });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ paygCreditPercentBps: 4500 });
    expect(repo.update).toHaveBeenCalledWith('plan-x', { paygCreditPercentBps: 4500 });
    expect(rateAudits()).toEqual([
      { planId: 'plan-x', actorId: 'admin-1', before: 3000, after: 4500 },
    ]);
  });

  it.each([0, 10_000])('accepts the bound %d', async (rate) => {
    expect((await patch({ paygCreditPercentBps: rate })).status).toBe(200);
  });

  it.each([-1, 10_001, 12.5, '4500', null])('refuses %s', async (rate) => {
    const response = await patch({ paygCreditPercentBps: rate });

    expect(response.status).toBe(400);
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('keeps the stored rate and writes no audit when a save does not name it', async () => {
    const response = await patch({ name: 'Renamed' });

    expect(response.status).toBe(200);
    expect(repo.update).toHaveBeenCalledWith('plan-x', { name: 'Renamed' });
    expect(rateAudits()).toEqual([]);
  });

  it('refuses a normal user', async () => {
    expect((await patch({ paygCreditPercentBps: 9000 }, UserRole.USER)).status).toBe(403);
    expect(repo.update).not.toHaveBeenCalled();
  });
});
