import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppConfig, assertAntivirusEnabledInProduction } from './app.config';

describe('CLAMAV_ENABLED=false fails open, so production refuses to boot with it (ADR-262)', () => {
  it('refuses to boot in production', () => {
    expect(() => assertAntivirusEnabledInProduction(false, 'production')).toThrow(
      /CLAMAV_ENABLED=false is refused in production/,
    );
  });

  it('boots in production with the scanner on', () => {
    expect(() => assertAntivirusEnabledInProduction(true, 'production')).not.toThrow();
  });

  it.each(['development', 'test', undefined])('keeps the development switch in %s', (nodeEnv) => {
    expect(() => assertAntivirusEnabledInProduction(false, nodeEnv)).not.toThrow();
  });

  describe('through AppConfig.validate (the boot path)', () => {
    const base = {
      FILES_DATABASE_URL: 'postgresql://x',
      REDIS_URL: 'redis://x',
      RABBITMQ_URL: 'amqp://x',
      JWT_SECRET: 'j'.repeat(32),
      INTER_SERVICE_AUTH_TOKEN: 'a-real-looking-service-token-0123456789abcdef',
    };
    afterEach(() => {
      vi.unstubAllEnvs();
    });
    const stub = (env: Record<string, string>): void => {
      for (const [key, value] of Object.entries({ ...base, ...env })) {
        vi.stubEnv(key, value);
      }
    };

    it('throws when production sets CLAMAV_ENABLED=false', () => {
      stub({ NODE_ENV: 'production', CLAMAV_ENABLED: 'false' });
      expect(() => AppConfig.validate()).toThrow(/CLAMAV_ENABLED=false is refused in production/);
    });

    it('boots in production when it is unset (the default is on)', () => {
      stub({ NODE_ENV: 'production' });
      vi.stubEnv('CLAMAV_ENABLED', '');
      delete process.env['CLAMAV_ENABLED'];
      expect(AppConfig.validate().CLAMAV_ENABLED).toBe(true);
    });

    it('boots in development with the scanner off', () => {
      stub({ NODE_ENV: 'development', CLAMAV_ENABLED: 'false' });
      expect(AppConfig.validate().CLAMAV_ENABLED).toBe(false);
    });
  });
});
