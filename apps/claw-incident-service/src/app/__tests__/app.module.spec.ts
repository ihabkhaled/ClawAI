import 'reflect-metadata';
import { RabbitMQModule } from '@claw/shared-rabbitmq';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';

describe('Incident AppModule', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('registers RabbitMQ, the one error filter and the five global guards', async () => {
    vi.stubEnv('INCIDENT_DATABASE_URL', 'postgresql://localhost:5432/claw_incident');
    vi.stubEnv('REDIS_URL', 'redis://redis:6379');
    vi.stubEnv('RABBITMQ_URL', 'amqp://rabbitmq:5672');
    vi.stubEnv('AUTH_SERVICE_URL', 'https://auth-service:4001');
    vi.stubEnv('INTER_SERVICE_AUTH_TOKEN', 'x'.repeat(32));
    vi.stubEnv('JWT_SECRET', 'x'.repeat(32));

    const { AppModule } = await import('../app.module');
    const imports = Reflect.getMetadata('imports', AppModule) as Array<{ module?: unknown }>;
    const providers = Reflect.getMetadata('providers', AppModule) as Array<{ provide?: unknown }>;

    expect(imports).not.toContain(undefined);
    expect(imports.some((module) => module.module === RabbitMQModule)).toBe(true);
    expect(providers.filter(({ provide }) => provide === APP_FILTER)).toHaveLength(1);
    expect(providers.filter(({ provide }) => provide === APP_GUARD)).toHaveLength(5);
  });
});
