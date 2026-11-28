import { afterEach, describe, expect, it, vi } from 'vitest';

import type { PinnedAddress } from '../../types/ip-address.types';
import { hostResolution } from '../dns-guard.utility';
import { internalHostOf } from '../internal-target.utility';

const stubbed = hostResolution.resolve;
const answer = (...addresses: string[]): void => {
  hostResolution.resolve = (): Promise<PinnedAddress[]> =>
    Promise.resolve(
      addresses.map((address) => ({ address, family: address.includes(':') ? 6 : 4 })),
    );
};

afterEach(() => {
  hostResolution.resolve = stubbed;
  vi.useRealTimers();
});

describe('internalHostOf', () => {
  it.each([
    ['http://169.254.169.254/latest/meta-data', '169.254.169.254'],
    ['https://metadata.google.internal/computeMetadata/v1/', 'metadata.google.internal'],
    ['http://localhost:4001/api/v1/health', 'localhost'],
    ['http://127.0.0.1/', '127.0.0.1'],
    ['http://2130706433/', '127.0.0.1'],
    ['http://0x7f.1/', '127.0.0.1'],
    ['http://10.0.0.5:8080/admin', '10.0.0.5'],
    ['http://192.168.1.1/', '192.168.1.1'],
    ['http://[::1]/', '[::1]'],
    ['http://[::ffff:127.0.0.1]/', '[::ffff:7f00:1]'],
    ['http://claw-auth-service:4001/api/v1/internal/users', 'claw-auth-service'],
    ['https://vault.internal/', 'vault.internal'],
    ['ftp://user:pass@172.16.0.9/x', '172.16.0.9'],
  ])('names the host of %s without any DNS lookup', async (url, host) => {
    const resolve = vi.fn();
    hostResolution.resolve = resolve;
    await expect(internalHostOf(url)).resolves.toBe(host);
    expect(resolve).not.toHaveBeenCalled();
  });

  it('names a public-looking host whose DNS answer is not public (rebinding, nip.io)', async () => {
    answer('93.184.216.34', '10.0.0.1');
    await expect(internalHostOf('https://127.0.0.1.nip.io/')).resolves.toBe('127.0.0.1.nip.io');
    answer('169.254.169.254');
    await expect(internalHostOf('https://rebind.example.com/')).resolves.toBe('rebind.example.com');
    answer('::1');
    await expect(internalHostOf('https://v6.example.com/')).resolves.toBe('v6.example.com');
  });

  it.each(['https://example.com/a', 'http://example.com:8080/', 'https://8.8.8.8/'])(
    'is null for a public host: %s',
    async (url) => {
      await expect(internalHostOf(url)).resolves.toBeNull();
    },
  );

  it('is null for a public IPv6 literal (its brackets are not sent to the resolver)', async () => {
    const resolve = vi.fn().mockResolvedValue([{ address: '2606:4700::1111', family: 6 }]);
    hostResolution.resolve = resolve;
    await expect(internalHostOf('https://[2606:4700::1111]/')).resolves.toBeNull();
    expect(resolve).toHaveBeenCalledWith('2606:4700::1111');
  });

  it('is null for a name that does not resolve, a resolver that throws and a malformed URL', async () => {
    hostResolution.resolve = (): Promise<PinnedAddress[]> => Promise.reject(new Error('ENOTFOUND'));
    await expect(internalHostOf('https://typo.example.com/')).resolves.toBeNull();
    answer();
    await expect(internalHostOf('https://empty-answer.example.com/')).resolves.toBeNull();
    await expect(internalHostOf('not a url')).resolves.toBeNull();
    await expect(internalHostOf('')).resolves.toBeNull();
  });

  it('gives up on a resolver that hangs (it reads as not internal, never as a stuck request)', async () => {
    vi.useFakeTimers();
    hostResolution.resolve = (): Promise<PinnedAddress[]> => new Promise(() => {});
    const pending = internalHostOf('https://slow.example.com/');
    await vi.advanceTimersByTimeAsync(2001);
    await expect(pending).resolves.toBeNull();
  });
});
