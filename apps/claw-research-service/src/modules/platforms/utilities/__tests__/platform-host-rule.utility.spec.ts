import { describe, expect, it } from 'vitest';

import { isPlatformApiHost } from '../platform-http.utility';
import { isHostAllowed, isSingleLabelSubdomain } from '../platform-host-rule.utility';

describe('isSingleLabelSubdomain', () => {
  it('accepts exactly one label in front of the apex', () => {
    expect(isSingleLabelSubdomain('writer.substack.com', 'substack.com')).toBe(true);
    expect(isSingleLabelSubdomain('My-Blog.blogspot.com', 'blogspot.com')).toBe(true);
  });

  it.each([
    'substack.com',
    'a.b.substack.com',
    'evilsubstack.com',
    'substack.com.evil.test',
    '-x.substack.com',
    'x-.substack.com',
    '.substack.com',
  ])('refuses %s', (host) => {
    expect(isSingleLabelSubdomain(host, 'substack.com')).toBe(false);
  });
});

describe('isHostAllowed', () => {
  it('matches an exact host or a one-label wildcard rule', () => {
    expect(isHostAllowed('medium.com', ['medium.com'])).toBe(true);
    expect(isHostAllowed('x.tumblr.com', ['*.tumblr.com'])).toBe(true);
    expect(isHostAllowed('tumblr.com', ['*.tumblr.com'])).toBe(false);
    expect(isHostAllowed('x.y.tumblr.com', ['*.tumblr.com'])).toBe(false);
    expect(isHostAllowed('evil.com', ['medium.com'])).toBe(false);
  });
});

describe('isPlatformApiHost', () => {
  it('allows per-author hosts of the three blog platforms and nothing around them', () => {
    expect(isPlatformApiHost('writer.substack.com')).toBe(true);
    expect(isPlatformApiHost('blog.tumblr.com')).toBe(true);
    expect(isPlatformApiHost('blog.blogspot.com')).toBe(true);
    expect(isPlatformApiHost('substack.com')).toBe(false);
    expect(isPlatformApiHost('a.b.tumblr.com')).toBe(false);
    expect(isPlatformApiHost('blogspot.com.evil.test')).toBe(false);
  });

  it('allows every host a platform content adapter declares', async () => {
    const { PLATFORM_CONTENT_ADAPTER_LIST } = await import('../../../platform-content/adapters');
    const refused = PLATFORM_CONTENT_ADAPTER_LIST.flatMap((adapter) =>
      adapter.hosts
        .filter((host) => !host.startsWith('*.'))
        .filter((host) => !isPlatformApiHost(host))
        .map((host) => `${adapter.id}:${host}`),
    );
    expect(refused).toEqual([]);
  });
});
