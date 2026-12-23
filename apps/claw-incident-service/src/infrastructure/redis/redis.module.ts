import { Global, Logger, Module } from '@nestjs/common';
import Redis from 'ioredis';

import { AppConfig } from '../../app/config/app.config';
import { REDIS_CLIENT, REDIS_COMMAND_TIMEOUT_MS } from './constants/redis.constants';
import { RedisService } from './redis.service';

@Global()
@Module({
  providers: [
    {
      provide: REDIS_CLIENT,
      useFactory: (): Redis => {
        // Everything this service asks Redis is a limit or a replay check, so a command fails at once instead of
        // waiting in a queue for a connection: the caller refuses the request (threat F15).
        const client = new Redis(AppConfig.get().REDIS_URL, {
          maxRetriesPerRequest: 1,
          enableOfflineQueue: false,
          commandTimeout: REDIS_COMMAND_TIMEOUT_MS,
        });
        const logger = new Logger('IncidentRedis');
        client.on('error', (error: Error) => {
          logger.warn(`connection: ${error.name}`);
        });
        return client;
      },
    },
    RedisService,
  ],
  exports: [RedisService],
})
export class RedisModule {}
