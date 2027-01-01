import { Global, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ENTITLEMENTS_ADAPTER, PaygMeter } from '@claw/shared-entitlements';
import { RabbitMQService } from '@claw/shared-rabbitmq';

import { prismaDouble } from '../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { VIDEO_MONEY_PORT, VIDEO_PICTURE_PORT } from '../constants/video-project-runtime.constants';
import { VideoProjectFinisherManager } from '../managers/video-project-finisher.manager';
import { VideoProjectPicturesManager } from '../managers/video-project-pictures.manager';
import { VideoProjectRunnerManager } from '../managers/video-project-runner.manager';
import { VideoProjectModule } from '../video-project.module';

// What `AppModule` gives every module globally; nothing else is stubbed, so a missing provider fails here.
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

describe('the video project module with its true wiring', () => {
  it('builds every provider, the picture path included', async () => {
    const module = await Test.createTestingModule({
      imports: [AppGlobalsModule, VideoProjectModule],
    }).compile();

    for (const token of [
      VideoProjectRunnerManager,
      VideoProjectPicturesManager,
      VideoProjectFinisherManager,
      VIDEO_PICTURE_PORT,
      VIDEO_MONEY_PORT,
    ]) {
      expect(module.get(token, { strict: false })).toBeDefined();
    }
  });
});
