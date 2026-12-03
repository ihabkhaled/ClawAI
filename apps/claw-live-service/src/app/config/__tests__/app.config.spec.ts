/// <reference types="vitest/globals" />
import { HIGHLIGHT_WORKER_FORBIDDEN_ENV } from '../../../common/constants/highlight-worker-access.constants';
import {
  highlightWorkerTestEnv,
  testWorkerToken,
} from '../../../common/utilities/__tests__/highlight-worker-env.helper';
import { deriveHighlightWorkerDbPassword } from '../../../common/utilities/highlight-worker-db.utility';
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

    for (const role of ['api', 'all']) {
      stubBaseEnv({ LIVE_ROLE: role });
      expect(AppConfig.validate().LIVE_ROLE).toBe(role);
    }
    for (const [name, value] of Object.entries(highlightWorkerTestEnv())) vi.stubEnv(name, value);
    expect(AppConfig.validate().LIVE_ROLE).toBe('highlight-worker');

    stubBaseEnv({ LIVE_ROLE: 'render' });
    expect(() => AppConfig.validate()).toThrow('LIVE_ROLE');
  });

  describe('LIVE_ROLE=highlight-worker keeps secrets out of the media container', () => {
    const KEY = 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6a7b8c9d0e1f2a3b4c5d6a7b8c9d0e1f2';

    /** Only what the production worker is given: nothing else of the API environment. */
    function stubWorkerEnv(overrides: Record<string, string> = {}): void {
      for (const [name, value] of Object.entries({ ...highlightWorkerTestEnv(), ...overrides })) {
        vi.stubEnv(name, value);
      }
    }

    function bootError(): string {
      try {
        AppConfig.validate();
      } catch (error) {
        return String(error);
      }
      throw new Error('expected a boot error');
    }

    it('boots from its own few variables, with no sibling service and no secret', () => {
      stubWorkerEnv();
      const config = AppConfig.validate();
      expect(config.LIVE_ROLE).toBe('highlight-worker');
      expect(config.JWT_SECRET).toBeUndefined();
      expect(config.ENCRYPTION_KEY).toBeUndefined();
      expect(config.INTER_SERVICE_AUTH_TOKEN).toBe('');
      expect(config.REDIS_URL).toBe('');
      expect(config.RABBITMQ_URL).toBe('');
      expect(config.AUTH_SERVICE_URL).toBe('');
      expect(config.HIGHLIGHT_EGRESS_URL).toBe('http://egress.test:3128');
      expect(config.HIGHLIGHT_WORKER_TOKEN).toBe(testWorkerToken());
    });

    it.each([
      ['unset', ''],
      ['not a proxy address', 'https://egress.test:3128'],
      ['with credentials', 'http://u:p@egress.test:3128'],
    ])('refuses to start with the egress proxy %s: it has no other way out', (_label, value) => {
      stubWorkerEnv({ HIGHLIGHT_EGRESS_URL: value });
      expect(bootError()).toContain('HIGHLIGHT_EGRESS_URL');
    });

    it('no other role chains its egress, whatever the shared .env says', () => {
      stubBaseEnv({ HIGHLIGHT_EGRESS_URL: 'http://egress.test:3128' });
      expect(AppConfig.validate().HIGHLIGHT_EGRESS_URL).toBeUndefined();
    });

    it('connects as the restricted role, with a password derived from its own token', () => {
      stubWorkerEnv();
      const url = new URL(AppConfig.validate().LIVE_DATABASE_URL);
      expect(url.username).toBe('claw_highlight_worker');
      expect(url.password).toBe(deriveHighlightWorkerDbPassword(testWorkerToken()));
      expect(url.password).not.toContain(testWorkerToken());
    });

    it.each([...HIGHLIGHT_WORKER_FORBIDDEN_ENV])(
      'refuses to start with %s, naming it and never its value',
      (name) => {
        const value = `${KEY.slice(0, 40)}leak`;
        stubWorkerEnv({ [name]: value });
        const message = bootError();
        expect(message).toContain(name);
        expect(message).not.toContain(value);
        expect(message).not.toContain(value.slice(0, 16));
      },
    );

    it('names the three that matter most in the forbidden list', () => {
      expect(HIGHLIGHT_WORKER_FORBIDDEN_ENV).toEqual(
        expect.arrayContaining(['INTER_SERVICE_AUTH_TOKEN', 'JWT_SECRET', 'ENCRYPTION_KEY']),
      );
    });

    it.each([
      ['the database owner', 'postgresql://claw:owner-pass@pg-live:5432/claw_live'],
      ['another role', 'postgresql://claw@pg-live:5432/claw_live'],
      ['a password', 'postgresql://claw_highlight_worker:p@pg-live:5432/claw_live'],
      [
        'a password parameter',
        'postgresql://claw_highlight_worker@pg-live:5432/claw_live?password=p',
      ],
      ['a user parameter', 'postgresql://claw_highlight_worker@pg-live:5432/claw_live?user=claw'],
      ['no URL', 'pg-live'],
    ])('refuses a database URL with %s, without echoing it', (_name, databaseUrl) => {
      stubWorkerEnv({ LIVE_DATABASE_URL: databaseUrl });
      const message = bootError();
      expect(message).toContain('LIVE_DATABASE_URL');
      expect(message).not.toContain(databaseUrl);
    });

    it.each([
      ['missing', ''],
      ['short', 'abc'],
      ['one character repeated', 'a'.repeat(64)],
      ['with a space', `${'abcdefghij'.repeat(4)} x`],
    ])('refuses a worker token that is %s', (_name, token) => {
      stubWorkerEnv({ HIGHLIGHT_WORKER_TOKEN: token });
      expect(bootError()).toContain('HIGHLIGHT_WORKER_TOKEN');
    });

    it('requires the gateway URL', () => {
      stubWorkerEnv({ LIVE_SERVICE_URL: '' });
      expect(bootError()).toContain('LIVE_SERVICE_URL');
    });

    it('has no close-token key to hand out', () => {
      stubWorkerEnv();
      AppConfig.validate();
      expect(() => AppConfig.jwtSecret()).toThrow('JWT_SECRET');
    });

    it('never reads the development switch that skips the upload scan: it always scans (ADR-259)', () => {
      stubWorkerEnv({ HIGHLIGHT_UPLOAD_SCAN_DEV_SKIP: 'true', NODE_ENV: 'development' });
      expect(AppConfig.validate().HIGHLIGHT_UPLOAD_SCAN_DEV_SKIP).toBe(false);
    });
  });

  describe('the development switch that skips the upload scan (ADR-259)', () => {
    it('is off by default and parses as a flag', () => {
      stubBaseEnv();
      delete process.env['HIGHLIGHT_UPLOAD_SCAN_DEV_SKIP'];
      expect(AppConfig.validate().HIGHLIGHT_UPLOAD_SCAN_DEV_SKIP).toBe(false);
      stubBaseEnv({ HIGHLIGHT_UPLOAD_SCAN_DEV_SKIP: 'true', NODE_ENV: 'development' });
      expect(AppConfig.validate().HIGHLIGHT_UPLOAD_SCAN_DEV_SKIP).toBe(true);
    });

    it('stops production from booting with it set, naming it', () => {
      stubBaseEnv({ HIGHLIGHT_UPLOAD_SCAN_DEV_SKIP: 'true', NODE_ENV: 'production' });
      expect(() => AppConfig.validate()).toThrow('HIGHLIGHT_UPLOAD_SCAN_DEV_SKIP');
    });

    it('refuses a value that is not true or false', () => {
      stubBaseEnv({ HIGHLIGHT_UPLOAD_SCAN_DEV_SKIP: 'yes' });
      expect(() => AppConfig.validate()).toThrow('HIGHLIGHT_UPLOAD_SCAN_DEV_SKIP');
    });
  });

  describe('the worker token on the API side', () => {
    const KEY = 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6a7b8c9d0e1f2a3b4c5d6a7b8c9d0e1f2';

    it('is optional: Live boots without it, and the gateway then refuses everything', () => {
      stubBaseEnv({ HIGHLIGHT_WORKER_TOKEN: '' });
      expect(AppConfig.validate().HIGHLIGHT_WORKER_TOKEN).toBeUndefined();
    });

    it.each([
      ['INTER_SERVICE_AUTH_TOKEN', { INTER_SERVICE_AUTH_TOKEN: KEY }],
      ['JWT_SECRET', { JWT_SECRET: KEY }],
      ['ENCRYPTION_KEY', { ENCRYPTION_KEY: KEY }],
    ])('refuses to boot when it equals %s', (_name, other) => {
      stubBaseEnv({ HIGHLIGHT_WORKER_TOKEN: KEY, ...other });
      expect(() => AppConfig.validate()).toThrow('HIGHLIGHT_WORKER_TOKEN must differ');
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
