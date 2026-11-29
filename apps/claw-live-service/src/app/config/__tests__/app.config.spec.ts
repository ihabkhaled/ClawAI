/// <reference types="vitest/globals" />
import { AppConfig } from '../app.config';

const DATABASE_URL = 'postgresql://claw:claw_secret@localhost:5432/claw_live';

function stubBaseEnv(overrides: Record<string, string> = {}): void {
  const env: Record<string, string> = {
    JWT_SECRET: 'x'.repeat(32),
    LIVE_DATABASE_URL: DATABASE_URL,
    REDIS_URL: 'redis://localhost:6379',
    AUTH_SERVICE_URL: 'https://auth-service:4001',
    CHAT_SERVICE_URL: 'https://chat-service:4002',
    CONNECTOR_SERVICE_URL: 'https://connector-service:4003',
    FILE_SERVICE_URL: 'https://file-service:4006',
    FILE_GENERATION_SERVICE_URL: 'https://file-generation-service:4013',
    INTER_SERVICE_AUTH_TOKEN: 'y'.repeat(32),
    ...overrides,
  };
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
}

describe('AppConfig', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('loads the configured port, database and sibling service urls', () => {
    stubBaseEnv({ LIVE_SERVICE_PORT: '4022', CLAW_HOSTNAME: 'live.test' });

    expect(AppConfig.validate()).toMatchObject({
      LIVE_SERVICE_PORT: 4022,
      LIVE_DATABASE_URL: DATABASE_URL,
      FILE_SERVICE_URL: 'https://file-service:4006',
      CLAW_HOSTNAME: 'live.test',
    });
  });

  it('defaults the port, broker, worker concurrency and keeps plain http sources off', () => {
    stubBaseEnv();
    delete process.env['LIVE_SERVICE_PORT'];
    delete process.env['RABBITMQ_URL'];
    delete process.env['LIVE_ALLOW_HTTP_SOURCES'];
    delete process.env['LIVE_WORKER_MAX_CONCURRENCY'];
    delete process.env['LIVE_TWITCH_CLIENT_ID'];

    const config = AppConfig.validate();
    expect(config.LIVE_SERVICE_PORT).toBe(4022);
    expect(config.RABBITMQ_URL).toBe('amqp://localhost:5672');
    expect(config.LIVE_ALLOW_HTTP_SOURCES).toBe(false);
    expect(config.LIVE_WORKER_MAX_CONCURRENCY).toBe(4);
    expect(config.LIVE_TWITCH_CLIENT_ID).toBe('');
  });

  it('parses the http-source flag and the worker concurrency', () => {
    stubBaseEnv({ LIVE_ALLOW_HTTP_SOURCES: 'true', LIVE_WORKER_MAX_CONCURRENCY: '8' });

    const config = AppConfig.validate();
    expect(config.LIVE_ALLOW_HTTP_SOURCES).toBe(true);
    expect(config.LIVE_WORKER_MAX_CONCURRENCY).toBe(8);
  });

  it('rejects a malformed flag, port and worker concurrency', () => {
    stubBaseEnv({ LIVE_ALLOW_HTTP_SOURCES: 'yes' });
    expect(() => AppConfig.validate()).toThrow('LIVE_ALLOW_HTTP_SOURCES');

    stubBaseEnv({ LIVE_ALLOW_HTTP_SOURCES: 'false', LIVE_SERVICE_PORT: 'invalid' });
    expect(() => AppConfig.validate()).toThrow('Invalid environment configuration');

    stubBaseEnv({ LIVE_SERVICE_PORT: '4022', LIVE_WORKER_MAX_CONCURRENCY: '0' });
    expect(() => AppConfig.validate()).toThrow('LIVE_WORKER_MAX_CONCURRENCY');
  });

  it('boots without ENCRYPTION_KEY, and treats an empty value as not set', () => {
    stubBaseEnv();
    delete process.env['ENCRYPTION_KEY'];
    expect(AppConfig.validate().ENCRYPTION_KEY).toBeUndefined();

    stubBaseEnv({ ENCRYPTION_KEY: '   ' });
    expect(AppConfig.validate().ENCRYPTION_KEY).toBeUndefined();
  });

  it('accepts a 64-hex ENCRYPTION_KEY and refuses a weak or malformed one', () => {
    const key = 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6a7b8c9d0e1f2a3b4c5d6a7b8c9d0e1f2';
    stubBaseEnv({ ENCRYPTION_KEY: key });
    expect(AppConfig.validate().ENCRYPTION_KEY).toBe(key);

    stubBaseEnv({ ENCRYPTION_KEY: '0'.repeat(64) });
    expect(() => AppConfig.validate()).toThrow('ENCRYPTION_KEY');

    stubBaseEnv({ ENCRYPTION_KEY: 'short' });
    expect(() => AppConfig.validate()).toThrow('ENCRYPTION_KEY');
  });

  it('never echoes a bad ENCRYPTION_KEY value in the error', () => {
    stubBaseEnv({ ENCRYPTION_KEY: 'super-secret-not-hex' });
    expect(() => AppConfig.validate()).toThrow(/ENCRYPTION_KEY/);
    try {
      AppConfig.validate();
    } catch (error) {
      expect(String(error)).not.toContain('super-secret-not-hex');
    }
  });

  it('defaults LIVE_ROLE to api (never the engine by accident) and accepts the three roles only', () => {
    stubBaseEnv();
    delete process.env['LIVE_ROLE'];
    expect(AppConfig.validate().LIVE_ROLE).toBe('api');

    for (const role of ['api', 'highlight-worker', 'all']) {
      stubBaseEnv({ LIVE_ROLE: role });
      expect(AppConfig.validate().LIVE_ROLE).toBe(role);
    }

    stubBaseEnv({ LIVE_ROLE: 'render' });
    expect(() => AppConfig.validate()).toThrow('LIVE_ROLE');
  });

  describe('LIVE_ROLE=highlight-worker keeps secrets out of the media container', () => {
    const KEY = 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6a7b8c9d0e1f2a3b4c5d6a7b8c9d0e1f2';

    function stubWorkerEnv(overrides: Record<string, string> = {}): void {
      stubBaseEnv({ LIVE_ROLE: 'highlight-worker', ...overrides });
      delete process.env['JWT_SECRET'];
      delete process.env['ENCRYPTION_KEY'];
      for (const [name, value] of Object.entries(overrides)) vi.stubEnv(name, value);
    }

    it('boots without JWT_SECRET and without ENCRYPTION_KEY', () => {
      stubWorkerEnv();
      const config = AppConfig.validate();
      expect(config.LIVE_ROLE).toBe('highlight-worker');
      expect(config.JWT_SECRET).toBeUndefined();
      expect(config.ENCRYPTION_KEY).toBeUndefined();
    });

    it('treats an empty JWT_SECRET and an empty ENCRYPTION_KEY as not set (compose passes NAME=)', () => {
      stubWorkerEnv({ JWT_SECRET: '', ENCRYPTION_KEY: '' });
      expect(AppConfig.validate().JWT_SECRET).toBeUndefined();
    });

    it('refuses a set ENCRYPTION_KEY with an error that names the variable and never the value', () => {
      stubWorkerEnv({ ENCRYPTION_KEY: KEY });
      expect(() => AppConfig.validate()).toThrow('ENCRYPTION_KEY');
      try {
        AppConfig.validate();
        throw new Error('expected a boot error');
      } catch (error) {
        expect(String(error)).toContain('ENCRYPTION_KEY');
        expect(String(error)).not.toContain(KEY);
        expect(String(error)).not.toContain(KEY.slice(0, 16));
      }
    });

    it('still validates a JWT_SECRET that is set', () => {
      stubWorkerEnv({ JWT_SECRET: 'short' });
      expect(() => AppConfig.validate()).toThrow('JWT_SECRET');
    });

    it('has no close-token key to hand out', () => {
      stubWorkerEnv();
      AppConfig.validate();
      expect(() => AppConfig.jwtSecret()).toThrow('JWT_SECRET');
    });
  });

  describe('api and all keep requiring JWT_SECRET and accept ENCRYPTION_KEY', () => {
    const KEY = 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6a7b8c9d0e1f2a3b4c5d6a7b8c9d0e1f2';

    it.each(['api', 'all'])('LIVE_ROLE=%s refuses a missing JWT_SECRET', (role) => {
      stubBaseEnv({ LIVE_ROLE: role });
      delete process.env['JWT_SECRET'];
      expect(() => AppConfig.validate()).toThrow('JWT_SECRET');
      stubBaseEnv({ LIVE_ROLE: role, JWT_SECRET: '' });
      expect(() => AppConfig.validate()).toThrow('JWT_SECRET');
    });

    it.each(['api', 'all'])('LIVE_ROLE=%s loads both secrets and hands out the key', (role) => {
      stubBaseEnv({ LIVE_ROLE: role, ENCRYPTION_KEY: KEY });
      const config = AppConfig.validate();
      expect(config.JWT_SECRET).toBe('x'.repeat(32));
      expect(config.ENCRYPTION_KEY).toBe(KEY);
      expect(AppConfig.jwtSecret()).toBe('x'.repeat(32));
    });
  });

  it('rejects a missing database url and a short service token', () => {
    stubBaseEnv({
      LIVE_DATABASE_URL: '',
      INTER_SERVICE_AUTH_TOKEN: 'short',
      LIVE_ALLOW_HTTP_SOURCES: 'false',
      LIVE_WORKER_MAX_CONCURRENCY: '4',
    });

    expect(() => AppConfig.validate()).toThrow('LIVE_DATABASE_URL');
  });
});
