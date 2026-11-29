import 'reflect-metadata';
import { type DynamicModule, Global, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { HighlightStage } from '@claw/shared-types';
import { describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import {
  HIGHLIGHT_CHARGE_PORT,
  HIGHLIGHT_MEDIA_TOOL_PORT,
  HIGHLIGHT_MEDIA_WORKSPACE_PORT,
  HIGHLIGHT_MODEL_GATEWAY_PORT,
  HIGHLIGHT_RESEARCH_PORT,
  HIGHLIGHT_STAGE_REGISTRY,
} from '../../contracts/constants/highlight-tokens.constants';
import { HighlightResearchModule } from '../../research/highlight-research.module';
import { HighlightAnalysisModule } from '../highlight-analysis.module';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({}) },
}));
vi.mock('../../../../infrastructure/database/prisma/prisma.service', () => ({
  PrismaService: class FakePrismaToken {},
}));

@Global()
@Module({})
class FakeNeighboursModule {
  static with(tokens: readonly (symbol | typeof PrismaService)[], registry: object): DynamicModule {
    const providers = [
      ...tokens.map((token) => ({ provide: token, useValue: {} })),
      { provide: HIGHLIGHT_STAGE_REGISTRY, useValue: registry },
    ];
    return {
      module: FakeNeighboursModule,
      providers,
      exports: providers.map((provider) => provider.provide),
    };
  }
}

async function boot(tokens: readonly symbol[]) {
  const registry = { register: vi.fn(), missingStages: () => [] };
  const moduleRef = await Test.createTestingModule({
    imports: [
      FakeNeighboursModule.with([PrismaService, ...tokens], registry),
      HighlightAnalysisModule,
      HighlightResearchModule,
    ],
  }).compile();
  await moduleRef.init();
  const stages = registry.register.mock.calls.map(
    ([handler]) => (handler as { stage: HighlightStage }).stage,
  );
  const research: unknown = moduleRef.get(HIGHLIGHT_RESEARCH_PORT, { strict: false });
  await moduleRef.close();
  return { stages: [...stages].sort(), research };
}

describe('analysis and research modules', () => {
  it("register their three stages (SCAN is media's) once every port exists, and provide web search", async () => {
    const { stages, research } = await boot([
      HIGHLIGHT_MEDIA_TOOL_PORT,
      HIGHLIGHT_MEDIA_WORKSPACE_PORT,
      HIGHLIGHT_CHARGE_PORT,
      HIGHLIGHT_MODEL_GATEWAY_PORT,
    ]);
    expect(stages).toEqual(
      [HighlightStage.OBSERVE, HighlightStage.RESEARCH, HighlightStage.TRANSCRIBE].sort(),
    );
    expect(research).toHaveProperty('search');
  });

  it('boot with no neighbour at all and register nothing', async () => {
    await expect(boot([])).resolves.toMatchObject({ stages: [] });
  });

  it('keep research without the media package', async () => {
    await expect(boot([HIGHLIGHT_MODEL_GATEWAY_PORT])).resolves.toMatchObject({
      stages: [HighlightStage.RESEARCH],
    });
  });
});
