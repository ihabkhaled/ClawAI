import { createHmac } from 'node:crypto';
import { EventEmitter } from 'node:events';
import type { RequestOptions } from 'node:https';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { getWebhookConfig } from '../../alerting/config';
import { postWebhook, sendHttps, type WebhookDeps } from '../webhook-client';
import { isPublicAddress } from '../webhook-target';

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('node:https', () => ({ request }));

const NOW = new Date('2026-12-10T10:00:00.000Z');
const PUBLIC = '93.184.216.34';

function deps(
  status = 200,
  addresses: string[] = [PUBLIC],
): WebhookDeps & { sent: RequestOptions[] } {
  const sent: RequestOptions[] = [];
  return {
    sent,
    resolve: async () => addresses,
    send: async (options) => {
      sent.push(options);
      return status;
    },
    now: () => NOW,
  };
}

afterEach(() => {
  delete process.env['WATCHDOG_WEBHOOK_URL'];
  delete process.env['WATCHDOG_WEBHOOK_SECRET'];
  request.mockReset();
});

describe('getWebhookConfig', () => {
  it('is off when no URL is set', () => {
    expect(getWebhookConfig()).toBeNull();
    process.env['WATCHDOG_WEBHOOK_URL'] = '   ';
    expect(getWebhookConfig()).toBeNull();
  });

  it('reads the URL and the optional secret', () => {
    process.env['WATCHDOG_WEBHOOK_URL'] = 'https://hooks.example.test/x';
    expect(getWebhookConfig()).toEqual({ url: 'https://hooks.example.test/x', secret: null });
    process.env['WATCHDOG_WEBHOOK_SECRET'] = 'test-value';
    expect(getWebhookConfig()?.secret).toBe('test-value');
  });
});

describe('isPublicAddress', () => {
  it.each([
    '127.0.0.1',
    '10.1.2.3',
    '172.20.0.5',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '::1',
    '::',
    'fd00::1',
    'fe80::1',
    '::ffff:127.0.0.1',
    '2002:7f00:1::',
    'not-an-address',
  ])('refuses %s', (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  it.each([PUBLIC, '2606:2800:220:1::1'])('allows %s', (address) => {
    expect(isPublicAddress(address)).toBe(true);
  });
});

describe('postWebhook', () => {
  const config = { url: 'https://hooks.example.test:8443/in?x=1', secret: 'test-value' };

  it('posts to the resolved address with the name kept for TLS, and signs the body', async () => {
    const fake = deps();
    await postWebhook(config, '{"a":1}', fake);
    const options = fake.sent[0];
    expect(options).toMatchObject({
      method: 'POST',
      host: PUBLIC,
      servername: 'hooks.example.test',
      port: 8443,
      path: '/in?x=1',
    });
    const expected = createHmac('sha256', 'test-value')
      .update(`${NOW.toISOString()}.{"a":1}`)
      .digest('hex');
    expect(options?.headers).toMatchObject({
      host: 'hooks.example.test:8443',
      'x-claw-timestamp': NOW.toISOString(),
      'x-claw-signature': `sha256=${expected}`,
    });
  });

  it('sends no signature header without a secret', async () => {
    const fake = deps();
    await postWebhook({ ...config, secret: null }, '{}', fake);
    expect(fake.sent[0]?.headers).not.toHaveProperty('x-claw-signature');
  });

  it.each([
    'http://hooks.example.test/in',
    'ftp://hooks.example.test/in',
    'not a url',
    'https://127.0.0.1/in',
    'https://[::1]/in',
    'https://2130706433/in',
  ])('refuses %s without sending', async (url) => {
    const fake = deps();
    await expect(postWebhook({ url, secret: null }, '{}', fake)).rejects.toThrow('webhook');
    expect(fake.sent).toHaveLength(0);
  });

  it('refuses a name when any of its addresses is private, or when it has none', async () => {
    for (const addresses of [[PUBLIC, '10.0.0.7'], []]) {
      const fake = deps(200, addresses);
      await expect(postWebhook(config, '{}', fake)).rejects.toThrow('not a public address');
      expect(fake.sent).toHaveLength(0);
    }
  });

  it.each([301, 302, 307, 400, 500])(
    'treats %i as not delivered, with one request',
    async (code) => {
      const fake = deps(code);
      const failure = await postWebhook(config, '{}', fake).catch((error: Error) => error.message);
      expect(failure).toContain(String(code));
      expect(failure).not.toContain('hooks.example.test');
      expect(fake.sent).toHaveLength(1);
    },
  );
});

describe('sendHttps', () => {
  it('sets a timeout and returns a redirect status without following it', async () => {
    request.mockImplementation((_options, onResponse: (response: unknown) => void) => {
      const outgoing = Object.assign(new EventEmitter(), {
        end: () => onResponse({ statusCode: 302, destroy: vi.fn() }),
      });
      return outgoing;
    });
    await expect(sendHttps({ host: PUBLIC }, '{}')).resolves.toBe(302);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0]?.[0]).toHaveProperty('signal');
  });

  it('says plainly that nothing answered in time', async () => {
    request.mockImplementation(() => {
      const outgoing = Object.assign(new EventEmitter(), {
        end: () =>
          outgoing.emit(
            'error',
            Object.assign(new Error('The operation was aborted'), { name: 'AbortError' }),
          ),
      });
      return outgoing;
    });
    await expect(sendHttps({ host: PUBLIC }, '{}')).rejects.toThrow('no answer within 10 seconds');
  });

  it('rejects when the request fails', async () => {
    request.mockImplementation(() => {
      const outgoing = Object.assign(new EventEmitter(), {
        end: () => outgoing.emit('error', new Error('timed out')),
      });
      return outgoing;
    });
    await expect(sendHttps({ host: PUBLIC }, '{}')).rejects.toThrow('timed out');
  });
});
