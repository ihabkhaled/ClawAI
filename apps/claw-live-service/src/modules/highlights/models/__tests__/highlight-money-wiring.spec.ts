import 'reflect-metadata';
import { Global, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { LIVE_REDIS_CLIENT } from '../../../../infrastructure/redis/constants/redis.constants';
import { HighlightBillingModule } from '../../billing/highlight-billing.module';
import { HighlightSpendRecoveryService } from '../../billing/services/highlight-spend-recovery.service';
import {
  HIGHLIGHT_CHARGE_PORT,
  HIGHLIGHT_ESTIMATE_PORT,
  HIGHLIGHT_MODEL_GATEWAY_PORT,
  HIGHLIGHT_POLICY_PORT,
  HIGHLIGHT_TOKEN_METER_PORT,
} from '../../contracts/constants/highlight-tokens.constants';
import { HighlightTokensModule } from '../../tokens/highlight-tokens.module';
import { HighlightModelsModule } from '../highlight-models.module';

const role = vi.hoisted(() => ({ value: 'api' }));
vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      LIVE_ROLE: role.value,
      AUTH_SERVICE_URL: 'http://auth.test',
      INTER_SERVICE_AUTH_TOKEN: 'token',
    }),
  },
}));

@Global()
// In the app the policy module is global; admission reads it for a Free job's picks.
@Module({
  providers: [
    { provide: PrismaService, useValue: {} },
    { provide: HIGHLIGHT_POLICY_PORT, useValue: {} },
    // The Redis module is global in the app; the pick lease reads it.
    { provide: LIVE_REDIS_CLIENT, useValue: {} },
  ],
  exports: [PrismaService, HIGHLIGHT_POLICY_PORT, LIVE_REDIS_CLIENT],
})
class FakePrismaModule {}

describe('billing and models wiring', () => {
  it('Nest resolves every provider and exports the three contract ports', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        FakePrismaModule,
        HighlightBillingModule,
        HighlightModelsModule,
        HighlightTokensModule,
      ],
    }).compile();
    await moduleRef.init();
    for (const token of [
      HIGHLIGHT_CHARGE_PORT,
      HIGHLIGHT_ESTIMATE_PORT,
      HIGHLIGHT_MODEL_GATEWAY_PORT,
      HIGHLIGHT_TOKEN_METER_PORT,
    ]) {
      expect(moduleRef.get<object>(token)).toBeDefined();
    }
    await moduleRef.close();
  });

  it.each([
    ['api', 1],
    ['highlight-worker', 0],
    ['all', 1],
  ])('the recovery sweep timer in role %s: %i', async (liveRole, timers) => {
    role.value = liveRole;
    const interval = vi.spyOn(globalThis, 'setInterval');
    const service = new HighlightSpendRecoveryService({} as never);
    service.onModuleInit();
    expect(interval).toHaveBeenCalledTimes(timers);
    service.onModuleDestroy();
    interval.mockRestore();
  });
});
