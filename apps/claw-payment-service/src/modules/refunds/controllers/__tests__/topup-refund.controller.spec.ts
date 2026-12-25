import 'reflect-metadata';
import { type ExecutionContext, ForbiddenException, RequestMethod } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PermissionGuard } from '@claw/shared-entitlements';
import { Permission, UserRole } from '@claw/shared-types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { topupTransactionsQuerySchema } from '../../dto/topup-refund-query.dto';
import { RefundsModule } from '../../refunds.module';
import { TopupRefundQueryService } from '../../services/topup-refund-query.service';
import { TopupRefundReadRepository } from '../../repositories/topup-refund-read.repository';
import { TopupRefundController } from '../topup-refund.controller';

// Only this module's own lists are read; the imported modules would ask for a full environment.
vi.mock('../../../billing/billing.module', () => ({ BillingModule: class {} }));
vi.mock('../../../gateways/gateways.module', () => ({ GatewaysModule: class {} }));
vi.mock('../../../outbox/outbox.module', () => ({ OutboxModule: class {} }));
vi.mock('../../../scheduled-jobs/scheduled-jobs.module', () => ({ ScheduledJobsModule: class {} }));
vi.mock('../../../tunable-settings/tunable-settings.module', () => ({
  TunableSettingsModule: class {},
}));

const handler = TopupRefundController.prototype.listTopupTransactions;

const contextFor = (user: { id: string; role: string } | undefined): ExecutionContext =>
  ({
    getHandler: () => handler,
    getClass: () => TopupRefundController,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  }) as unknown as ExecutionContext;

describe('TopupRefundController', () => {
  const adapter = { getEntitlements: vi.fn() };
  const guard = new PermissionGuard(new Reflector(), adapter as never);
  const operator = { id: 'operator-1', role: UserRole.OPERATOR };

  beforeEach(() => vi.clearAllMocks());

  it('is registered in the refunds module with what it needs', () => {
    expect(Reflect.getMetadata('controllers', RefundsModule)).toContain(TopupRefundController);
    expect(Reflect.getMetadata('providers', RefundsModule)).toEqual(
      expect.arrayContaining([TopupRefundQueryService, TopupRefundReadRepository]),
    );
  });

  it('only reads: one GET route and no other', () => {
    expect(Reflect.getMetadata('method', handler)).toBe(RequestMethod.GET);
    expect(Object.getOwnPropertyNames(TopupRefundController.prototype)).toEqual([
      'constructor',
      'listTopupTransactions',
    ]);
  });

  it('refuses a user without billing administration', async () => {
    adapter.getEntitlements.mockResolvedValue({ isAdmin: false, permissions: [] });

    await expect(guard.canActivate(contextFor(operator))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('lets a holder of the permission in', async () => {
    adapter.getEntitlements.mockResolvedValue({
      isAdmin: false,
      permissions: [Permission.ADMIN_PLANS_MANAGE],
    });

    await expect(guard.canActivate(contextFor(operator))).resolves.toBe(true);
  });

  it('refuses a request with nobody signed in', async () => {
    await expect(guard.canActivate(contextFor(undefined))).rejects.toThrow();
  });

  it('bounds the page a caller may ask for', () => {
    expect(topupTransactionsQuerySchema.parse({})).toEqual({ page: 1, limit: 20 });
    expect(topupTransactionsQuerySchema.parse({ page: '2', limit: '50' })).toEqual({
      page: 2,
      limit: 50,
    });
    for (const bad of [{ page: '0' }, { limit: '101' }, { limit: 'x' }, { userId: 'u' }]) {
      expect(topupTransactionsQuerySchema.safeParse(bad).success).toBe(false);
    }
  });
});
