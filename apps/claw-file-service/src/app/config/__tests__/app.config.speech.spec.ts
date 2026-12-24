import { vi } from 'vitest';

import type { AppConfig } from '../app.config';

describe('LOCAL_SPEECH_BASE_URL', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  const load = async (value: string | undefined): Promise<string> => {
    vi.stubEnv('FILES_DATABASE_URL', 'postgresql://db.test/claw_files');
    vi.stubEnv('REDIS_URL', 'redis://redis.test:6379');
    vi.stubEnv('RABBITMQ_URL', 'amqp://mq.test');
    vi.stubEnv('JWT_SECRET', 'j'.repeat(32));
    vi.stubEnv('INTER_SERVICE_AUTH_TOKEN', 't'.repeat(40));
    vi.stubEnv('LOCAL_SPEECH_BASE_URL', value);
    vi.resetModules();
    const fresh = (await import('../app.config')) as { AppConfig: typeof AppConfig };
    fresh.AppConfig.validate();
    return fresh.AppConfig.get().LOCAL_SPEECH_BASE_URL;
  };

  it('is off when no speech container is configured', async () => {
    await expect(load(undefined)).resolves.toBe('');
  });

  it('is used when the deployment declares it', async () => {
    await expect(load('http://speech:8000')).resolves.toBe('http://speech:8000');
  });
});
