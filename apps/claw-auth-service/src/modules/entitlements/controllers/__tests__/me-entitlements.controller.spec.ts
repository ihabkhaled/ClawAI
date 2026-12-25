import { type Mock, vi } from 'vitest';
import { Test, type TestingModule } from '@nestjs/testing';
import { MeEntitlementsController } from '../me-entitlements.controller';
import { EntitlementsService } from '../../services/entitlements.service';
import { PlanTermsService } from '../../../plans/services/plan-terms.service';
import { UsageViewService } from '../../services/usage-view.service';
import { UserRole } from '../../../../common/enums';

describe('MeEntitlementsController', () => {
  let controller: MeEntitlementsController;
  let serviceMock: { getForUser: Mock };
  let usageMock: { getForUser: Mock };

  let termsMock: { forUser: Mock };

  beforeEach(async () => {
    serviceMock = { getForUser: vi.fn() };
    usageMock = { getForUser: vi.fn() };
    termsMock = { forUser: vi.fn().mockResolvedValue(null) };
    const module: TestingModule = await Test.createTestingModule({
      controllers: [MeEntitlementsController],
      providers: [
        { provide: EntitlementsService, useValue: serviceMock },
        { provide: UsageViewService, useValue: usageMock },
        { provide: PlanTermsService, useValue: termsMock },
      ],
    }).compile();
    controller = module.get<MeEntitlementsController>(MeEntitlementsController);
  });

  it('resolves entitlements for the authenticated user only', async () => {
    const expected = {
      userId: 'u1',
      role: 'USER',
      isAdmin: false,
      permissions: ['CHAT_USE'],
      plan: null,
      allowedModels: [],
      allowedProviders: [],
      quota: { dailyLimit: 50000, used: 0, remaining: 50000, unlimited: false },
    };
    serviceMock.getForUser.mockResolvedValue(expected);

    const result = await controller.getMyEntitlements({
      id: 'u1',
      email: 'a@b',
      role: UserRole.USER,
    } as never);

    // Must derive the id from the token's user, never from a client-supplied param.
    expect(serviceMock.getForUser).toHaveBeenCalledWith('u1');
    expect(result).toEqual({ ...expected, planTerms: null });
  });

  it('shows the credit in force and never the money limit', async () => {
    serviceMock.getForUser.mockResolvedValue({ userId: 'u1', isAdmin: false });
    termsMock.forUser.mockResolvedValue({
      priceVersion: 2,
      monthlyCreditMicroUsd: 2_800_000n,
      monthlyCostLimitMicroUsd: 1_400_000n,
    });

    const result = await controller.getMyEntitlements({ id: 'u1' } as never);

    expect(result.planTerms).toEqual({ priceVersion: 2, monthlyCreditMicroUsd: '2800000' });
    expect(JSON.stringify(result)).not.toContain('1400000');
  });

  it('gives an administrator no plan terms', async () => {
    serviceMock.getForUser.mockResolvedValue({ userId: 'u1', isAdmin: true });

    const result = await controller.getMyEntitlements({ id: 'u1' } as never);

    expect(result.planTerms).toBeNull();
    expect(termsMock.forUser).not.toHaveBeenCalled();
  });
});
