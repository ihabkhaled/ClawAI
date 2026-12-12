import { Global, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { EventPattern } from '@claw/shared-types';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { AccountDeletionModule } from '../account-deletion.module';

const rabbit = { subscribe: vi.fn().mockResolvedValue(undefined) };

/** The three providers the app module supplies globally, stubbed. */
@Global()
@Module({
  providers: [
    { provide: RabbitMQService, useValue: rabbit },
    { provide: PrismaService, useValue: {} },
    { provide: RedisService, useValue: {} },
  ],
  exports: [RabbitMQService, PrismaService, RedisService],
})
class GlobalStubsModule {}

describe('Chat AccountDeletionModule', () => {
  it('resolves every provider and subscribes to user.deleted exactly once at boot', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [GlobalStubsModule, AccountDeletionModule],
    }).compile();

    await moduleRef.init();

    expect(rabbit.subscribe).toHaveBeenCalledTimes(1);
    expect(rabbit.subscribe).toHaveBeenCalledWith(EventPattern.USER_DELETED, expect.any(Function));
    await moduleRef.close();
  });
});
