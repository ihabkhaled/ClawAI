import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { site, noIndex } = vi.hoisted(() => ({
  site: { url: 'https://claw.example' },
  noIndex: { value: false },
}));

vi.mock('@/lib/site/site-config', () => ({
  getSiteUrl: (): string => site.url,
  shouldNoIndexEverything: (): boolean => noIndex.value,
}));

// RFC 9116: a security researcher finds where to report a problem. The contact is the deployment's
// own contact page, so no email address is published.
describe('/.well-known/security.txt', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-29T00:00:00Z'));
    noIndex.value = false;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('points at this deployment contact page and expires within a year', async () => {
    const { GET } = await import('@/app/.well-known/security.txt/route');

    const response = GET();

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    await expect(response.text()).resolves.toBe(
      [
        'Contact: https://claw.example/contact',
        'Expires: 2027-05-28T00:00:00.000Z',
        'Preferred-Languages: en, ar',
        'Canonical: https://claw.example/.well-known/security.txt',
        '',
      ].join('\n'),
    );
  });

  it('publishes nothing for a preview or unconfigured deployment', async () => {
    noIndex.value = true;
    const { GET } = await import('@/app/.well-known/security.txt/route');

    expect(GET().status).toBe(404);
  });
});
