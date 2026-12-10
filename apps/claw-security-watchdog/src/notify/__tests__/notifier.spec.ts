import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WatchdogAlertSummary } from '../../alerting/types/alerting.types';

import { WatchdogNotifier, type EmailChannel } from '../notifier';

function alert(overrides: Partial<WatchdogAlertSummary> = {}): WatchdogAlertSummary {
  return {
    id: 'a1',
    findingId: 'f1',
    recommendedAction: 'alert',
    severity: 'high',
    explanation: 'GET /x?token=abc123\r\n<script>',
    confidence: 1,
    isLikelyRealThreat: true,
    domain: 'log',
    source: '192.0.2.10',
    detectedAt: new Date('2026-12-10T00:00:00Z'),
    status: 'pending',
    emailSentAt: null,
    digestBatchId: null,
    acknowledged: false,
    acknowledgedAt: null,
    acknowledgedByUserId: null,
    createdAt: new Date('2026-12-10T00:00:00Z'),
    ...overrides,
  };
}

function email(result: boolean | Error): EmailChannel {
  const send = async (): Promise<boolean> => {
    if (result instanceof Error) throw result;
    return result;
  };
  return { sendImmediateAlert: send, sendReminder: send, sendDigest: send, sendReport: send };
}

afterEach(() => {
  delete process.env['WATCHDOG_WEBHOOK_URL'];
});

const enableWebhook = (): void => {
  process.env['WATCHDOG_WEBHOOK_URL'] = 'https://hooks.example.test/in';
};

describe('WatchdogNotifier', () => {
  it('claims nothing was delivered when neither channel is configured', async () => {
    const post = vi.fn();
    const notifier = new WatchdogNotifier(email(false), post);
    expect(await notifier.sendImmediateAlert(alert())).toBe(false);
    expect(await notifier.sendDigest([alert()])).toBe(false);
    expect(await notifier.sendReport({ subject: 's', lines: [] })).toBe(false);
    expect(post).not.toHaveBeenCalled();
  });

  it('counts a webhook delivery when email is off', async () => {
    enableWebhook();
    const post = vi.fn().mockResolvedValue(undefined);
    expect(await new WatchdogNotifier(email(false), post).sendImmediateAlert(alert())).toBe(true);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('throws when every configured channel fails', async () => {
    enableWebhook();
    const post = vi.fn().mockRejectedValue(new Error('webhook answered 500'));
    await expect(new WatchdogNotifier(email(false), post).sendReminder(alert())).rejects.toThrow(
      '500',
    );
    await expect(
      new WatchdogNotifier(email(new Error('smtp down')), post).sendImmediateAlert(alert()),
    ).rejects.toThrow('smtp down');
  });

  it('reports delivered when one channel works and the other fails', async () => {
    enableWebhook();
    const post = vi.fn().mockRejectedValue(new Error('webhook answered 500'));
    expect(await new WatchdogNotifier(email(true), post).sendImmediateAlert(alert())).toBe(true);
  });

  it('sends redacted, single-line, capped fields', async () => {
    enableWebhook();
    const post = vi.fn().mockResolvedValue(undefined);
    await new WatchdogNotifier(email(false), post).sendImmediateAlert(
      alert({ outcome: 'served', source: 'x'.repeat(5_000) }),
    );
    const body = String(post.mock.calls[0]?.[1]);
    expect(body).not.toContain('abc123');
    const payload = JSON.parse(body) as { text: string; alert: Record<string, string> };
    expect(payload.text).toContain('ATTACK SERVED');
    expect(payload.text).not.toMatch(/[\r\n]/);
    expect(payload.text).toContain('From xxx');
    expect(payload.text).toContain('Dashboard: http');
    expect(payload.alert['source']?.length).toBeLessThan(110);
    expect(Object.keys(payload.alert)).not.toContain('acknowledgedByUserId');
  });

  it('writes the top entries, served first, and the dashboard link into the digest text', async () => {
    enableWebhook();
    const post = vi.fn().mockResolvedValue(undefined);
    const many = Array.from({ length: 8 }, (_, i) =>
      alert({ severity: 'low', source: `192.0.2.${i}`, ...(i === 7 ? { outcome: 'served' } : {}) }),
    );
    await new WatchdogNotifier(email(false), post).sendDigest(many, 'lead');
    const { text } = JSON.parse(String(post.mock.calls[0]?.[1])) as { text: string };
    expect(text.split('\n')[1]).toContain('SERVED 192.0.2.7');
    expect(text).toContain('3 more on the dashboard.');
    expect(text).toContain('Dashboard: http');
  });

  it('says how long a reminded alert has been open', async () => {
    enableWebhook();
    const post = vi.fn().mockResolvedValue(undefined);
    const createdAt = new Date(Date.now() - 125 * 60_000);
    await new WatchdogNotifier(email(false), post).sendReminder(alert({ createdAt }));
    const { text } = JSON.parse(String(post.mock.calls[0]?.[1])) as { text: string };
    expect(text).toContain('Still unacknowledged after 2 h 5 min');
  });

  it('caps the alerts listed in a webhook digest', async () => {
    enableWebhook();
    const post = vi.fn().mockResolvedValue(undefined);
    const many = Array.from({ length: 50 }, () => alert({ severity: 'low' }));
    await new WatchdogNotifier(email(false), post).sendDigest(many, 'lead');
    const payload = JSON.parse(String(post.mock.calls[0]?.[1])) as {
      alerts: unknown[];
      notListed: number;
      total: number;
    };
    expect(payload.alerts).toHaveLength(20);
    expect(payload.notListed).toBe(30);
    expect(payload.total).toBe(50);
  });
});
