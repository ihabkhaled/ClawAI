import { afterEach, describe, expect, it } from 'vitest';

import { ResearchRole } from '../../common/enums/research-role.enum';
import { AppConfig } from '../config/app.config';

const BASE = {
  RESEARCH_DATABASE_URL: 'postgresql://x@localhost/x',
  REDIS_URL: 'redis://localhost:6379',
  RABBITMQ_URL: 'amqp://localhost:5672',
  JWT_SECRET: 'j'.repeat(40),
  ENCRYPTION_KEY: 'ab'.repeat(32),
  INTER_SERVICE_AUTH_TOKEN: 'i'.repeat(40),
};

describe('RESEARCH_ROLE in the config', () => {
  const saved = { ...process.env };

  afterEach(() => {
    for (const key of Object.keys(process.env)) {
      if (!(key in saved)) {
        Reflect.deleteProperty(process.env, key);
      }
    }
    Object.assign(process.env, saved);
  });

  function load(extra: Record<string, string | undefined>): ReturnType<typeof AppConfig.validate> {
    delete process.env['RESEARCH_ROLE'];
    Object.assign(process.env, BASE, extra);
    for (const [key, value] of Object.entries(extra)) {
      if (value === undefined) {
        Reflect.deleteProperty(process.env, key);
      }
    }
    return AppConfig.validate();
  }

  it('is all when unset outside production', () => {
    expect(load({ NODE_ENV: 'development' }).RESEARCH_ROLE).toBe(ResearchRole.ALL);
  });

  it.each([ResearchRole.API, ResearchRole.WORKER])('accepts %s in production', (role) => {
    expect(load({ NODE_ENV: 'production', RESEARCH_ROLE: role }).RESEARCH_ROLE).toBe(role);
  });

  it('refuses to boot in production with no role (jobs could have no runner)', () => {
    expect(() => load({ NODE_ENV: 'production' })).toThrow(/RESEARCH_ROLE/);
  });

  it('refuses all in production (two kinds of runner)', () => {
    expect(() => load({ NODE_ENV: 'production', RESEARCH_ROLE: 'all' })).toThrow(/RESEARCH_ROLE/);
  });

  it('refuses a role it does not know', () => {
    expect(() => load({ NODE_ENV: 'development', RESEARCH_ROLE: 'workers' })).toThrow(
      /RESEARCH_ROLE/,
    );
  });
});
