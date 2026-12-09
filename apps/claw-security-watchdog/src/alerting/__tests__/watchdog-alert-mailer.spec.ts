import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { WatchdogAlertMailer } from '../mailer/watchdog-alert-mailer';
import type { WatchdogAlertSummary } from '../types/alerting.types';

const { send } = vi.hoisted(() => ({ send: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@claw/shared-utilities/email', () => ({
  createSmtpEmailTransport: vi.fn(() => ({ send })),
}));

const ENV = {
  CONTACT_EMAIL_ENABLED: 'true',
  CONTACT_EMAIL_PROVIDER: 'smtp',
  CONTACT_SMTP_HOST: 'smtp.example.test',
  CONTACT_SMTP_USER: 'mailer',
  CONTACT_SMTP_PASS: 'not-a-real-value',
  CONTACT_EMAIL_FROM: 'watchdog@example.test',
  CONTACT_EMAIL_TO: 'ops@example.test',
};

function alert(): WatchdogAlertSummary {
  return {
    id: 'a1',
    findingId: 'f1',
    recommendedAction: 'alert',
    severity: 'high',
    explanation: 'unexpected listener',
    confidence: 0.9,
    isLikelyRealThreat: true,
    domain: 'network',
    source: 'host',
    detectedAt: new Date('2026-12-06T00:00:00Z'),
    status: 'pending',
    emailSentAt: null,
    digestBatchId: null,
    acknowledged: false,
    acknowledgedAt: null,
    acknowledgedByUserId: null,
    createdAt: new Date('2026-12-06T00:00:00Z'),
  } as WatchdogAlertSummary;
}

function configureEmail(): void {
  for (const [key, value] of Object.entries(ENV)) {
    process.env[key] = value;
  }
}

beforeEach(() => {
  send.mockClear();
});

afterEach(() => {
  for (const key of Object.keys(ENV)) {
    Reflect.deleteProperty(process.env, key);
  }
});

describe('WatchdogAlertMailer', () => {
  it('sends nothing and returns false when email is not configured', async () => {
    const mailer = new WatchdogAlertMailer();
    expect(await mailer.sendImmediateAlert(alert())).toBe(false);
    expect(await mailer.sendDigest([alert()])).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });

  it('sends one immediate email to the operator mailbox', async () => {
    configureEmail();
    expect(await new WatchdogAlertMailer().sendImmediateAlert(alert())).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
    const message = send.mock.calls[0]?.[0] as { from: string; to: string; subject: string };
    expect(message.from).toBe('watchdog@example.test');
    expect(message.to).toBe('ops@example.test');
    expect(message.subject.length).toBeGreaterThan(0);
  });

  it('sends a digest, and skips an empty one', async () => {
    configureEmail();
    const mailer = new WatchdogAlertMailer();
    expect(await mailer.sendDigest([])).toBe(false);
    expect(send).not.toHaveBeenCalled();
    expect(await mailer.sendDigest([alert(), alert()])).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
  });
});
