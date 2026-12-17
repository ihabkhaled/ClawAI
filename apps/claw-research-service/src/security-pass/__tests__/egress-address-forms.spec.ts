import { describe, expect, it } from 'vitest';
import { resolveApprovedAddresses } from '@claw/shared-utilities';

/**
 * Security pass (rule 69), threat 1: the shared address judgement behind every pinned fetch. A name that has
 * one private answer among public ones (DNS rebinding), an IPv6 form that wraps a private IPv4, a slow or
 * failing resolver, and odd number forms are all refused with nothing connected. Local: the resolver is
 * injected, no real lookup is made.
 */
const answers =
  (...list: string[]) =>
  (): Promise<readonly string[]> =>
    Promise.resolve(list);

describe('addresses a public name may resolve to', () => {
  it.each([
    ['one private answer among public ones', ['93.184.216.34', '10.0.0.5']],
    ['loopback', ['127.0.0.1']],
    ['link-local metadata', ['169.254.169.254']],
    ['carrier-grade NAT', ['100.64.0.1']],
    ['benchmark range', ['198.18.0.1']],
    ['multicast', ['224.0.0.1']],
    ['reserved class E', ['240.0.0.1']],
    ['unspecified', ['0.0.0.0']],
    ['IPv6 loopback', ['::1']],
    ['IPv4-mapped loopback', ['::ffff:127.0.0.1']],
    ['IPv4-mapped metadata', ['::ffff:169.254.169.254']],
    ['IPv4-mapped in hex', ['::ffff:a00:1']],
    ['NAT64 wrapped private', ['64:ff9b::a00:1']],
    ['6to4 wrapped private', ['2002:a00:1::1']],
    ['unique local', ['fd00::1']],
    ['link-local IPv6', ['fe80::1']],
    ['IPv6 metadata', ['fd00:ec2::254']],
  ])('refuses %s', async (_name, list) => {
    await expect(
      resolveApprovedAddresses('search.example.test', {
        allowPrivate: false,
        resolve: answers(...list),
      }),
    ).rejects.toBeDefined();
  });

  it('refuses a name that never answers, or answers with nothing, or with text', async () => {
    const hang = (): Promise<readonly string[]> => new Promise(() => {});
    await expect(
      resolveApprovedAddresses('slow.example.test', {
        allowPrivate: false,
        resolve: hang,
        dnsTimeoutMs: 50,
      }),
    ).rejects.toBeDefined();
    await expect(
      resolveApprovedAddresses('empty.example.test', { allowPrivate: false, resolve: answers() }),
    ).rejects.toBeDefined();
    await expect(
      resolveApprovedAddresses('text.example.test', {
        allowPrivate: false,
        resolve: answers('not-an-ip'),
      }),
    ).rejects.toBeDefined();
  });

  it('never admits cloud metadata, even when private is allowed on purpose', async () => {
    for (const bad of ['169.254.169.254', '::ffff:169.254.169.254', 'fd00:ec2::254']) {
      await expect(
        resolveApprovedAddresses('x.example.test', { allowPrivate: true, resolve: answers(bad) }),
      ).rejects.toBeDefined();
    }
    await expect(
      resolveApprovedAddresses('metadata.google.internal', { allowPrivate: true }),
    ).rejects.toBeDefined();
  });

  it('accepts only public answers', async () => {
    const ok = await resolveApprovedAddresses('search.example.test', {
      allowPrivate: false,
      resolve: answers('93.184.216.34', '2606:2800:220:1:248:1893:25c8:1946'),
    });
    expect(ok.map((a) => a.address)).toEqual([
      '93.184.216.34',
      '2606:2800:220:1:248:1893:25c8:1946',
    ]);
  });

  it('odd number forms of a literal host are not public', async () => {
    for (const host of ['2130706433', '0x7f000001', '017700000001', '127.1', '0177.0.0.1']) {
      // The system resolver reads these numeric forms itself (127.0.0.1) or refuses them; both end refused.
      await expect(resolveApprovedAddresses(host, { allowPrivate: false })).rejects.toBeDefined();
    }
  });
});
