import { Global, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ENTITLEMENTS_ADAPTER, PaygMeter } from '@claw/shared-entitlements';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { vi } from 'vitest';

import { prismaDouble } from '../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { AudioGenerationModule } from '../../audio-generation/audio-generation.module';
import { AudioGenerationRepository } from '../../audio-generation/repositories/audio-generation.repository';
import { AudioGenerationService } from '../../audio-generation/services/audio-generation.service';
import { ImagePlanGateManager } from '../../image-generation/managers/image-plan-gate.manager';
import { GeminiContentJudgeAdapter } from '../adapters/gemini-content-judge.adapter';
import { fakeJudge, NEUTRAL_ANSWER } from './fixtures/content-safety.fixture';

// What `AppModule` gives every module globally; nothing else is stubbed, so a missing import fails here.
@Global()
@Module({
  providers: [
    { provide: PrismaService, useValue: prismaDouble({}) },
    { provide: RedisService, useValue: {} },
    { provide: RabbitMQService, useValue: {} },
    { provide: PaygMeter, useValue: {} },
    { provide: ENTITLEMENTS_ADAPTER, useValue: {} },
  ],
  exports: [PrismaService, RedisService, RabbitMQService, PaygMeter, ENTITLEMENTS_ADAPTER],
})
class AppGlobalsModule {}

describe('the audio module with its real content gate', () => {
  it('starts, and refuses through the real wiring before any row', async () => {
    const judge = fakeJudge({ ...NEUTRAL_ANSWER, minor: 1 });
    const repository = { create: vi.fn() };
    const module = await Test.createTestingModule({
      imports: [AppGlobalsModule, AudioGenerationModule],
    })
      .overrideProvider(GeminiContentJudgeAdapter)
      .useValue(judge)
      .overrideProvider(AudioGenerationRepository)
      .useValue(repository)
      .overrideProvider(ImagePlanGateManager)
      .useValue({ assertCanGenerate: vi.fn() })
      .compile();

    await expect(
      module.get(AudioGenerationService).enqueueGeneration({
        userId: 'user-1',
        kind: 'SPEECH',
        provider: 'AUDIO_OPENAI',
        model: 'tts-1',
        prompt: 'A lighthouse at dusk',
      }),
    ).rejects.toMatchObject({ code: 'CONTENT_NOT_ALLOWED', status: 422 });
    expect(judge.judge).toHaveBeenCalledTimes(1);
    expect(repository.create).not.toHaveBeenCalled();
  });
});
