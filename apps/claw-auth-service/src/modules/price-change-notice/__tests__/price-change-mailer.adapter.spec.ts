import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PriceChangeMailer } from '../adapters/price-change-mailer.adapter';

const send = vi.fn();
const transport = vi.fn(() => ({ send }));
const reachable = vi.fn(async () => true);
const config: Record<string, unknown> = {};

vi.mock('@claw/shared-utilities/email', () => ({
  createSmtpEmailTransport: () => transport(),
  isSmtpReachable: () => reachable(),
}));
vi.mock('../../../app/config/app.config', () => ({ AppConfig: { get: () => config } }));

const email = { subject: 's', text: 't', html: 'h' };

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(config, {
    CONTACT_EMAIL_ENABLED: 'true',
    CONTACT_EMAIL_PROVIDER: 'smtp',
    CONTACT_SMTP_HOST: 'mail.example.test',
    CONTACT_SMTP_PORT: 587,
    CONTACT_SMTP_SECURE: 'false',
    CONTACT_SMTP_USER: 'sender',
    CONTACT_SMTP_PASS: 'not-a-secret',
    CONTACT_EMAIL_FROM: 'hello@example.test',
    PUBLIC_SITE_URL: 'https://example.test',
  });
});

describe('the price change mailer', () => {
  it('sends through the configured transport', async () => {
    const mailer = new PriceChangeMailer();

    await mailer.send('person@example.test', email);

    expect(mailer.isAvailable()).toBe(true);
    expect(mailer.siteUrl()).toBe('https://example.test');
    expect(send).toHaveBeenCalledWith({
      from: 'hello@example.test',
      to: 'person@example.test',
      ...email,
    });
  });

  it('refuses while mail is switched off', async () => {
    config['CONTACT_EMAIL_ENABLED'] = 'false';
    const mailer = new PriceChangeMailer();

    expect(mailer.isAvailable()).toBe(false);
    await expect(mailer.send('person@example.test', email)).rejects.toThrow('unavailable');
    expect(transport).not.toHaveBeenCalled();
    expect(await mailer.isReachable()).toBe(false);
    expect(reachable).not.toHaveBeenCalled();
  });

  it('asks the server whether it can be reached', async () => {
    expect(await new PriceChangeMailer().isReachable()).toBe(true);
    expect(reachable).toHaveBeenCalledTimes(1);
  });
});
