import 'reflect-metadata';
import { EntitlementsModule } from '@claw/shared-entitlements';
import { HighlightStage } from '@claw/shared-types';
import { Global, Inject, Injectable, Module, type OnModuleInit } from '@nestjs/common';
import { Test } from '@nestjs/testing';

import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { LIVE_REDIS_CLIENT } from '../../../../infrastructure/redis/constants/redis.constants';
import { HIGHLIGHT_STAGE_ORDER } from '../../contracts/constants/highlight-stage.constants';
import {
  HIGHLIGHT_DELETION_PORT,
  HIGHLIGHT_ENGINE_HEALTH_PORT,
  HIGHLIGHT_EVENT_PORT,
  HIGHLIGHT_FENCED_WRITER,
  HIGHLIGHT_POLICY_PORT,
  HIGHLIGHT_STAGE_REGISTRY,
} from '../../contracts/constants/highlight-tokens.constants';
import type { HighlightEngineHealthPort } from '../../contracts/ports/highlight-engine-health.port';
import type { HighlightStageRegistryPort } from '../../contracts/ports/highlight-stage-registry.port';
import { HighlightRealtimeModule } from '../../realtime/highlight-realtime.module';
import { HighlightEngineModule } from '../highlight-engine.module';
import { fakeHandler } from './support/highlight-engine-world';

// The real Nest graph: the exported tokens resolve from another module, optional ports are found
// when a global module provides them and tolerated when none does.
vi.mock('../../../../common/utilities/live-role.utility', () => ({
  currentRoleRunsHighlightEngine: () => false,
}));

@Global()
@Module({
  providers: [
    { provide: PrismaService, useValue: {} },
    { provide: LIVE_REDIS_CLIENT, useValue: {} },
  ],
  exports: [PrismaService, LIVE_REDIS_CLIENT],
})
class InfrastructureStubModule {}

@Global()
@Module({
  providers: [
    { provide: HIGHLIGHT_POLICY_PORT, useValue: {} },
    { provide: HIGHLIGHT_DELETION_PORT, useValue: {} },
  ],
  exports: [HIGHLIGHT_POLICY_PORT, HIGHLIGHT_DELETION_PORT],
})
class OtherPortsStubModule {}

/** A stage package: registers in onModuleInit, as the contract says. */
@Injectable()
class AllStages implements OnModuleInit {
  constructor(
    @Inject(HIGHLIGHT_STAGE_REGISTRY) private readonly registry: HighlightStageRegistryPort,
    @Inject(HIGHLIGHT_FENCED_WRITER) readonly writer: unknown,
    @Inject(HIGHLIGHT_EVENT_PORT) readonly events: unknown,
  ) {}

  onModuleInit(): void {
    for (const stage of HIGHLIGHT_STAGE_ORDER) this.registry.register(fakeHandler(stage));
  }
}

@Module({ providers: [AllStages] })
class StagesStubModule {}

const BASE = [
  EntitlementsModule.forRoot({
    authServiceUrl: 'http://auth.test',
    interServiceToken: 't'.repeat(32),
  }),
  InfrastructureStubModule,
  HighlightEngineModule,
  HighlightRealtimeModule,
];

describe('engine and realtime wiring', () => {
  it('boots and shuts down without any other Highlight module', async () => {
    const app = await Test.createTestingModule({ imports: BASE }).compile();
    await app.init();

    const health = app.get<HighlightEngineHealthPort>(HIGHLIGHT_ENGINE_HEALTH_PORT);
    const registry = app.get<HighlightStageRegistryPort>(HIGHLIGHT_STAGE_REGISTRY);
    expect(health.health().state).toBe('off');
    expect(registry.missingStages()).toContain(HighlightStage.SCAN);
    await app.close();
  });

  it('gives stage packages the registry, the writer and the event port', async () => {
    const app = await Test.createTestingModule({
      imports: [...BASE, OtherPortsStubModule, StagesStubModule],
    }).compile();
    await app.init();

    const stages = app.get(AllStages);
    expect(stages.writer).toBeDefined();
    expect(stages.events).toBeDefined();
    expect(app.get<HighlightStageRegistryPort>(HIGHLIGHT_STAGE_REGISTRY).missingStages()).toEqual(
      [],
    );
    await app.close();
  });
});
