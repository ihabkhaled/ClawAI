import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { describe, expect, it, vi } from 'vitest';

describe('Plugin AppModule dependency injection', () => {
  it('resolves every provider of the whole app graph, including the connections, bulk publish and tool-listing providers', async () => {
    vi.stubEnv('JWT_SECRET', 'x'.repeat(32));
    vi.stubEnv('PLUGIN_DATABASE_URL', 'postgresql://localhost:5432/claw_plugin');
    vi.stubEnv('AUTH_SERVICE_URL', 'https://auth-service:4001');
    vi.stubEnv('INTER_SERVICE_AUTH_TOKEN', 'x'.repeat(32));
    vi.stubEnv('PLUGIN_ENCRYPTION_KEY', 'd4'.repeat(32));
    const { AppModule } = await import('../app.module');
    const { PrismaService } = await import('../../infrastructure/database/prisma/prisma.service');
    const { PlatformConnectionsService } =
      await import('../../modules/platform-connections/services/platform-connections.service');
    const { PlatformPublishService } =
      await import('../../modules/admin-curation/services/platform-publish.service');
    const { InstallToolsManager } =
      await import('../../modules/runtime/managers/install-tools.manager');
    const { AgentToolsService } =
      await import('../../modules/agent-tools/services/agent-tools.service');
    const { ConnectSignInListener } =
      await import('../../modules/connect-requests/listeners/connect-sign-in.listener');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue({})
      .compile();
    expect(moduleRef.get(PlatformConnectionsService, { strict: false })).toBeDefined();
    expect(moduleRef.get(PlatformPublishService, { strict: false })).toBeDefined();
    expect(moduleRef.get(InstallToolsManager, { strict: false })).toBeDefined();
    expect(moduleRef.get(AgentToolsService, { strict: false })).toBeDefined();
    expect(moduleRef.get(ConnectSignInListener, { strict: false })).toBeDefined();
  });
});
