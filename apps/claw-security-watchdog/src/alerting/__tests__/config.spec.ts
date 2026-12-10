import { afterEach, describe, expect, it } from 'vitest';
import { getContactEmailConfig, getDigestIntervalMs } from '../config';

const ENV_KEYS = [
  'WATCHDOG_ALERT_DIGEST_INTERVAL_MS',
  'CONTACT_EMAIL_ENABLED',
  'CONTACT_EMAIL_PROVIDER',
  'CONTACT_SMTP_HOST',
  'CONTACT_SMTP_USER',
  'CONTACT_SMTP_PASS',
  'CONTACT_EMAIL_FROM',
  'CONTACT_EMAIL_TO',
] as const;

describe('getDigestIntervalMs', () => {
  afterEach(() => {
    delete process.env['WATCHDOG_ALERT_DIGEST_INTERVAL_MS'];
  });

  it('defaults to one day when unset', () => {
    expect(getDigestIntervalMs()).toBe(24 * 60 * 60 * 1000);
  });

  it('reads a configured positive integer', () => {
    process.env['WATCHDOG_ALERT_DIGEST_INTERVAL_MS'] = '900000';
    expect(getDigestIntervalMs()).toBe(900_000);
  });

  it('falls back to the default on a non-numeric or non-positive value', () => {
    process.env['WATCHDOG_ALERT_DIGEST_INTERVAL_MS'] = 'not-a-number';
    expect(getDigestIntervalMs()).toBe(24 * 60 * 60 * 1000);
    process.env['WATCHDOG_ALERT_DIGEST_INTERVAL_MS'] = '-5';
    expect(getDigestIntervalMs()).toBe(24 * 60 * 60 * 1000);
  });
});

describe('getContactEmailConfig', () => {
  afterEach(() => {
    for (const key of ENV_KEYS) {
      Reflect.deleteProperty(process.env, key);
    }
  });

  it('returns null when email delivery is not fully configured', () => {
    expect(getContactEmailConfig()).toBeNull();
  });

  it('returns the SMTP config when every required var is set', () => {
    process.env['CONTACT_EMAIL_ENABLED'] = 'true';
    process.env['CONTACT_EMAIL_PROVIDER'] = 'smtp';
    process.env['CONTACT_SMTP_HOST'] = 'smtp.example.com';
    process.env['CONTACT_SMTP_USER'] = 'mailer';
    process.env['CONTACT_SMTP_PASS'] = 'secret';
    process.env['CONTACT_EMAIL_FROM'] = 'watchdog@claw.ai';
    process.env['CONTACT_EMAIL_TO'] = 'ops@claw.ai';

    expect(getContactEmailConfig()).toEqual({
      smtp: { host: 'smtp.example.com', port: 587, secure: false, user: 'mailer', pass: 'secret' },
      from: 'watchdog@claw.ai',
      to: 'ops@claw.ai',
    });
  });
});
