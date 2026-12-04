import 'reflect-metadata';

import { Global, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { LIVE_REDIS_CLIENT } from '../../../infrastructure/redis/constants/redis.constants';
import { HIGHLIGHT_POLICY_PORT } from '../../highlights/contracts/constants/highlight-tokens.constants';
import { LivePolicyService } from '../../policy/services/live-policy.service';

/** The four things AppModule's global modules give; everything else must come from the imports. */
@Global()
@Module({
  providers: [
    { provide: PrismaService, useValue: {} },
    { provide: LivePolicyService, useValue: {} },
    { provide: LIVE_REDIS_CLIENT, useValue: {} },
    { provide: HIGHLIGHT_POLICY_PORT, useValue: {} },
  ],
  exports: [PrismaService, LivePolicyService, LIVE_REDIS_CLIENT, HIGHLIGHT_POLICY_PORT],
})
class FakeGlobalsModule {}

describe('MediaLinksModule', () => {
  it('resolves every dependency from its own imports, and AppModule loads it', async () => {
    vi.stubEnv('JWT_SECRET', 'j'.repeat(32));
    vi.stubEnv('LIVE_DATABASE_URL', 'postgresql://localhost:5432/claw_live');
    vi.stubEnv('REDIS_URL', 'redis://localhost:6379');
    vi.stubEnv('AUTH_SERVICE_URL', 'https://auth-service:4001');
    vi.stubEnv('CHAT_SERVICE_URL', 'https://chat-service:4002');
    vi.stubEnv('CONNECTOR_SERVICE_URL', 'https://connector-service:4003');
    vi.stubEnv('FILE_SERVICE_URL', 'https://file-service:4005');
    vi.stubEnv('FILE_GENERATION_SERVICE_URL', 'https://file-generation-service:4013');
    vi.stubEnv('INTER_SERVICE_AUTH_TOKEN', 'x'.repeat(32));
    const { MediaLinksModule } = await import('../media-links.module');
    const { MediaLinkFetchService } = await import('../services/media-link-fetch.service');
    const { AppModule } = await import('../../../app/app.module');

    const compiled = await Test.createTestingModule({
      imports: [FakeGlobalsModule, MediaLinksModule],
    }).compile();

    expect(compiled.get(MediaLinkFetchService)).toBeInstanceOf(MediaLinkFetchService);
    expect(Reflect.getMetadata('imports', AppModule)).toContain(MediaLinksModule);
    vi.unstubAllEnvs();
  });
});
