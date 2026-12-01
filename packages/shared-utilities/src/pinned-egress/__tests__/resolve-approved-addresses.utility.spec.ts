import { PinnedEgressErrorCode } from '../pinned-egress-error-code.enum';
import { resolveApprovedAddresses } from '../resolve-approved-addresses.utility';
import type { AddressResolver } from '../pinned-egress.types';

const answers =
  (...addresses: string[]): AddressResolver =>
  () =>
    Promise.resolve(addresses);

const PUBLIC_V4 = '93.184.216.34';
const PUBLIC_V6 = '2606:4700:4700::1111';

describe('resolveApprovedAddresses (public destinations)', () => {
  it('returns every public answer with its family, in order', async () => {
    await expect(
      resolveApprovedAddresses('cdn.example.com', {
        allowPrivate: false,
        resolve: answers(PUBLIC_V4, PUBLIC_V6),
      }),
    ).resolves.toEqual([
      { address: PUBLIC_V4, family: 4 },
      { address: PUBLIC_V6, family: 6 },
    ]);
  });

  it.each([
    '0.0.0.0',
    '127.0.0.1',
    '10.0.0.5',
    '172.20.0.3',
    '192.168.1.1',
    '169.254.1.1',
    '100.64.0.1',
    '::',
    '::1',
    'fd00::1',
    'fe80::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '::ffff:10.0.0.7',
    '64:ff9b::7f00:1',
    '2002:7f00:1::1',
  ])('refuses the whole name when ONE of its answers is %s', async (inside) => {
    await expect(
      resolveApprovedAddresses('rebind.example.com', {
        allowPrivate: false,
        resolve: answers(PUBLIC_V4, inside),
      }),
    ).rejects.toMatchObject({ code: PinnedEgressErrorCode.BLOCKED_ADDRESS });
  });

  it.each(['localhost', 'claw-auth-service', 'db.internal', 'printer.local', 'localhost.'])(
    'refuses the internal name %s whatever the resolver answers',
    async (host) => {
      const resolve = vi.fn(answers(PUBLIC_V4));

      await expect(
        resolveApprovedAddresses(host, { allowPrivate: false, resolve }),
      ).rejects.toMatchObject({ code: PinnedEgressErrorCode.BLOCKED_ADDRESS });
      expect(resolve).not.toHaveBeenCalled();
    },
  );

  it.each(['127.0.0.1', '[::1]', '::ffff:7f00:1', '[::ffff:169.254.169.254]', '192.168.0.9'])(
    'judges the IP literal %s without a lookup',
    async (literal) => {
      const resolve = vi.fn(answers(PUBLIC_V4));

      await expect(
        resolveApprovedAddresses(literal, { allowPrivate: false, resolve }),
      ).rejects.toThrow();
      expect(resolve).not.toHaveBeenCalled();
    },
  );

  it('passes a public IP literal through, brackets removed', async () => {
    await expect(
      resolveApprovedAddresses(`[${PUBLIC_V6}]`, { allowPrivate: false }),
    ).resolves.toEqual([{ address: PUBLIC_V6, family: 6 }]);
  });

  it.each<[string, AddressResolver]>([
    ['no answer', answers()],
    ['a lookup error', () => Promise.reject(new Error('ENOTFOUND'))],
    ['an answer that is not an address', answers('not-an-ip')],
  ])('fails closed on %s', async (_label, resolve) => {
    await expect(
      resolveApprovedAddresses('nowhere.example.com', { allowPrivate: false, resolve }),
    ).rejects.toThrow();
  });

  it('gives up on a resolver that never answers', async () => {
    await expect(
      resolveApprovedAddresses('slow.example.com', {
        allowPrivate: false,
        resolve: () => new Promise<readonly string[]>(vi.fn()),
        dnsTimeoutMs: 20,
      }),
    ).rejects.toMatchObject({ code: PinnedEgressErrorCode.UNRESOLVED });
  });
});

describe('resolveApprovedAddresses (a destination an administrator made private on purpose)', () => {
  it.each(['127.0.0.1', '10.1.2.3', '172.18.0.4', '192.168.65.254', '::1', 'fd12:3456::7'])(
    'admits %s (local Ollama, a self-hosted gateway, a compose service)',
    async (address) => {
      await expect(
        resolveApprovedAddresses('ollama', { allowPrivate: true, resolve: answers(address) }),
      ).resolves.toEqual([{ address, family: address.includes(':') ? 6 : 4 }]);
    },
  );

  it.each([
    '169.254.169.254',
    '100.100.100.200',
    '192.0.0.192',
    'fd00:ec2::254',
    '::ffff:a9fe:a9fe',
    '::ffff:169.254.169.254',
    '64:ff9b::a9fe:a9fe',
  ])('never admits a name that resolves to the metadata address %s', async (address) => {
    await expect(
      resolveApprovedAddresses('innocent.example.com', {
        allowPrivate: true,
        resolve: answers('10.0.0.1', address),
      }),
    ).rejects.toMatchObject({ code: PinnedEgressErrorCode.METADATA_ADDRESS });
  });

  it.each(['169.254.169.254', 'metadata.google.internal', '[fd00:ec2::254]'])(
    'refuses the metadata host %s before any lookup',
    async (host) => {
      const resolve = vi.fn(answers('10.0.0.1'));

      await expect(
        resolveApprovedAddresses(host, { allowPrivate: true, resolve }),
      ).rejects.toMatchObject({ code: PinnedEgressErrorCode.METADATA_ADDRESS });
      expect(resolve).not.toHaveBeenCalled();
    },
  );
});
