import { Global, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ENTITLEMENTS_ADAPTER } from '@claw/shared-entitlements';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { LIVE_REDIS_CLIENT } from '../../../../infrastructure/redis/constants/redis.constants';
import { HighlightAdminModule } from '../../admin/highlight-admin.module';
import {
  HIGHLIGHT_DELETION_PORT,
  HIGHLIGHT_JOB_VIEW_PORT,
  HIGHLIGHT_POLICY_PORT,
  HIGHLIGHT_RIGHTS_PORT,
  HIGHLIGHT_USER_PURGE_PORT,
} from '../../contracts/constants/highlight-tokens.constants';
import { HighlightPolicyModule } from '../../policy/highlight-policy.module';
import { HighlightRetentionModule } from '../../retention/highlight-retention.module';
import { HighlightJobsModule } from '../highlight-jobs.module';
import { HighlightFinalizeStageService } from '../services/highlight-finalize-stage.service';
import { HighlightQuoteService } from '../services/highlight-quote.service';
import { HighlightRightsService } from '../services/highlight-rights.service';
import { FakeHighlightPrisma } from './fixtures/highlight-fake-prisma.fixture';
import { seededPolicy } from './fixtures/highlight-world.fixture';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

vi.mock('../../../../common/utilities/live-role.utility', () => ({
  currentRoleRunsHighlightEngine: () => false,
  currentRoleRunsHighlightPublishing: () => false,
}));

const prisma = new FakeHighlightPrisma();

@Global()
@Module({
  providers: [
    { provide: PrismaService, useValue: prismaDouble(prisma) },
    { provide: LIVE_REDIS_CLIENT, useValue: {} },
    { provide: RabbitMQService, useValue: {} },
    { provide: ENTITLEMENTS_ADAPTER, useValue: {} },
  ],
  exports: [PrismaService, LIVE_REDIS_CLIENT, RabbitMQService, ENTITLEMENTS_ADAPTER],
})
class OnlyInfrastructureModule {}

/**
 * Live Intelligence runs in the same process, so the control modules must start when no other
 * Highlight package provides its port.
 */
describe('the control modules without the other packages', () => {
  async function boot() {
    const testing = await Test.createTestingModule({
      imports: [
        OnlyInfrastructureModule,
        HighlightPolicyModule,
        HighlightJobsModule,
        HighlightAdminModule,
        HighlightRetentionModule,
      ],
    }).compile();
    await testing.init();
    return testing;
  }

  it('boots and provides every port this package owns', async () => {
    const testing = await boot();
    for (const token of [
      HIGHLIGHT_POLICY_PORT,
      HIGHLIGHT_JOB_VIEW_PORT,
      HIGHLIGHT_RIGHTS_PORT,
      HIGHLIGHT_DELETION_PORT,
      HIGHLIGHT_USER_PURGE_PORT,
    ]) {
      expect(testing.get<unknown>(token, { strict: false })).toBeDefined();
    }
    expect(testing.get(HighlightFinalizeStageService, { strict: false }).stage).toBe('FINALIZE');
    await testing.close();
  });

  it('refuses new work as unavailable instead of failing', async () => {
    prisma.highlightPolicyVersion.add({ version: 1, activeKey: 'active', config: seededPolicy() });
    const testing = await boot();
    const quotes = testing.get(HighlightQuoteService, { strict: false });
    const caller = {
      policy: { version: 1, config: seededPolicy() },
      planSlug: 'pro',
      plan: seededPolicy().plans['pro']!,
    };
    await expect(
      quotes.quote('u1', { probeToken: 't', settings: {} as never, models: [] }, caller),
    ).rejects.toThrow('HIGHLIGHT_FEATURE_DISABLED');
    const rights = testing.get(HighlightRightsService, { strict: false });
    await expect(rights.hasAttestation('u1', 'job1')).resolves.toBe(false);
    await testing.close();
  });
});
