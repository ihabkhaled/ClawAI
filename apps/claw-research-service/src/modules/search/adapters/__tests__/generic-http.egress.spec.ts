import dnsPromises from 'node:dns/promises';
import { vi } from 'vitest';

import { GenericHttpFailure, GenericHttpSearchError } from '../../errors/generic-http-search.error';
import { GenericHttpAdapter } from '../generic-http.adapter';
import { contextOf, rejectionOf } from './support/generic-http.support';

/**
 * The adapter against the REAL pinned client (nothing mocked but the DNS answer). A public-looking name
 * that resolves to a private, loopback, link-local or metadata address is refused before any socket is
 * opened: the key is never sent anywhere that was not checked (rule 69, rule 21).
 */
describe('GenericHttpAdapter egress guard (real pinned client)', () => {
  const adapter = new GenericHttpAdapter();
  const answers = (...addresses: string[]): void => {
    vi.spyOn(dnsPromises, 'lookup').mockImplementation((() =>
      Promise.resolve(
        addresses.map((address) => ({ address, family: address.includes(':') ? 6 : 4 })),
      )) as unknown as typeof dnsPromises.lookup);
  };

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    ['a private address', ['10.0.0.5']],
    ['a loopback address', ['127.0.0.1']],
    ['the link-local metadata address', ['169.254.169.254']],
    ['a private IPv4 inside IPv6', ['::ffff:10.0.0.5']],
    ['IPv6 loopback', ['::1']],
    ['one private answer among public ones', ['93.184.216.34', '192.168.1.10']],
    ['a carrier-grade NAT address', ['100.64.0.1']],
  ])(
    'a name that resolves to %s is refused before a socket is opened',
    async (_label, addresses) => {
      answers(...addresses);

      const error = await adapter
        .search({ query: 'q', maxResults: 5 }, contextOf())
        .catch((caught: unknown) => caught as GenericHttpSearchError);

      expect(error).toBeInstanceOf(GenericHttpSearchError);
      expect((error as GenericHttpSearchError).failure).toBe(GenericHttpFailure.BLOCKED);
      expect((error as Error).message).toBe(
        'Custom provider request was refused by the address guard',
      );
    },
  );

  it('the health check refuses the same way and says so in a fixed sentence', async () => {
    answers('10.0.0.5');

    const health = await adapter.healthCheck(contextOf());

    expect(health).toMatchObject({
      healthy: false,
      errorMessage: 'Custom provider request was refused by the address guard',
    });
  });

  it('a name that does not resolve is an unreachable provider, not a crash, with fixed text', async () => {
    vi.spyOn(dnsPromises, 'lookup').mockRejectedValue(
      Object.assign(new Error('getaddrinfo ENOTFOUND search.vendor.example'), {
        code: 'ENOTFOUND',
      }),
    );

    const error = await rejectionOf(adapter.search({ query: 'q', maxResults: 5 }, contextOf()));

    expect(error.message).not.toContain('vendor.example');
  });
});
