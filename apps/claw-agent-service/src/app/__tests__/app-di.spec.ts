import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { useAgentTestConfig } from '../../common/testing/agent-test-env';
import { PrismaService } from '../../infrastructure/database/prisma/prisma.service';
import { AgentTunableSettingsModule } from '../../modules/tunable-settings/tunable-settings.module';

describe('Agent AppModule dependency injection', () => {
  it('resolves the whole app graph, so the service can start', async () => {
    useAgentTestConfig({ REDIS_URL: 'redis://localhost:1', RABBITMQ_URL: 'amqp://localhost:1' });
    const { AppModule } = await import('../app.module');

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue({})
      .compile();

    expect(moduleRef.get(AgentTunableSettingsModule, { strict: false })).toBeDefined();
  });
});
