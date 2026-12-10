import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server';
import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';

import { config, proxy } from '../proxy';

const middleware = proxy;

function buildRequest(pathname: string, headers?: HeadersInit): NextRequest {
  return new NextRequest(new URL(pathname, 'https://claw.example'), { headers });
}

describe('middleware X-Robots-Tag enforcement', () => {
  it('explicitly excludes crawler discovery files from middleware', () => {
    const matchers = config.matcher.join('\n');

    expect(matchers).toContain('ads\\.txt');
    expect(matchers).toContain('robots\\.txt');
    expect(matchers).toContain('sitemap\\.xml');
    // /rss.xml is the global, locale-neutral feed: it carries all thirteen
    // languages in one document, so a locale redirect on it would hand a
    // crawler one language and hide the rest.
    for (const path of ['/ads.txt', '/robots.txt', '/sitemap.xml', '/rss.xml']) {
      expect(
        unstable_doesMiddlewareMatch({
          config,
          nextConfig: {},
          url: `https://claw.example${path}`,
        }),
      ).toBe(false);
    }
  });

  it('runs on a watchdog address page although an IP address has dots', () => {
    for (const ip of ['192.0.2.50', '2001%3Adb8%3A%3A7']) {
      for (const prefix of ['/en', '/ar', '']) {
        const url = `https://claw.example${prefix}/admin/security/watchdog/addresses/${ip}`;

        expect(unstable_doesMiddlewareMatch({ config, nextConfig: {}, url })).toBe(true);
      }
    }
  });

  it('does not tag the public homepage as noindex', () => {
    const response = middleware(buildRequest('/en'));
    expect(response.headers.get('X-Robots-Tag')).toBeNull();
  });

  it('serves the root homepage directly in English', () => {
    const response = middleware(buildRequest('/'));

    expect(response.status).toBe(200);
    expect(response.headers.get('location')).toBeNull();
    expect(response.headers.get('x-middleware-request-x-claw-locale')).toBe('en');
    expect(response.headers.get('X-Robots-Tag')).toBeNull();
  });

  it('preserves explicit English and Arabic homepage routes', () => {
    const english = middleware(buildRequest('/en'));
    const arabic = middleware(buildRequest('/ar'));

    expect(english.status).toBe(200);
    expect(english.headers.get('x-middleware-rewrite')).toBe('https://claw.example/');
    expect(arabic.status).toBe(200);
    expect(arabic.headers.get('x-middleware-rewrite')).toBe('https://claw.example/');
  });

  it('renders the internal locale rewrite without redirecting back to the public path', () => {
    const localized = middleware(buildRequest('/en/login'));
    const locale = localized.headers.get('x-middleware-request-x-claw-locale');
    const rewriteMarker = localized.headers.get('x-middleware-request-x-claw-locale-rewrite');

    expect(locale).toBe('en');
    expect(rewriteMarker).toBe('1');

    const internal = middleware(
      buildRequest('/login', {
        'x-claw-locale': locale ?? '',
        'x-claw-locale-rewrite': rewriteMarker ?? '',
      }),
    );

    expect(internal.status).toBe(200);
    expect(internal.headers.get('location')).toBeNull();
  });

  it('tags every portal route as noindex', () => {
    for (const path of ['/en/chat', '/en/dashboard', '/en/admin/plans', '/en/settings']) {
      const response = middleware(buildRequest(path));
      expect(response.headers.get('X-Robots-Tag')).toBe('noindex, nofollow, noarchive');
    }
  });

  it('tags auth routes as noindex', () => {
    const response = middleware(buildRequest('/en/login'));
    expect(response.headers.get('X-Robots-Tag')).toBe('noindex, nofollow, noarchive');
  });

  it('tags an unregistered/unknown route as noindex by default', () => {
    const response = middleware(buildRequest('/en/totally-unknown-path'));
    expect(response.headers.get('X-Robots-Tag')).toBe('noindex, nofollow, noarchive');
  });

  it('serves registered public routes directly in English without a locale redirect', () => {
    for (const path of [
      '/contact?intent=enterprise',
      '/how-it-works',
      '/integrations/gmail',
      '/learn',
      '/learn/what-is-rag',
    ]) {
      const response = middleware(buildRequest(path));

      expect(response.status).toBe(200);
      expect(response.headers.get('location')).toBeNull();
      expect(response.headers.get('x-middleware-request-x-claw-locale')).toBe('en');
      expect(response.headers.get('X-Robots-Tag')).toBeNull();
    }
  });

  // Every in-app `router.push` and `<Link>` names a path without a language. Sending those to
  // English turned a new chat started in Arabic into an English, left-to-right page.
  it('sends a path without a language to the language of the last page the reader opened', () => {
    const response = middleware(buildRequest('/chat/abc?tab=files', { cookie: 'claw-locale=ar' }));

    // Temporary: a browser keeps a permanent redirect and would ignore a later language change.
    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe('https://claw.example/ar/chat/abc?tab=files');
  });

  it.each(['', 'claw-locale=xx', 'claw-locale=../evil'])(
    'falls back to English without a usable language choice (%s)',
    (cookie) => {
      const response = middleware(buildRequest('/chat/abc', { cookie }));

      expect(response.status).toBe(307);
      expect(response.headers.get('location')).toBe('https://claw.example/en/chat/abc');
    },
  );

  it('canonicalizes supported uppercase locale segments', () => {
    const response = middleware(buildRequest('/JA/contact'));

    expect(response.status).toBe(308);
    expect(response.headers.get('location')).toBe('https://claw.example/ja/contact');
  });

  it('runs middleware for every localized RSS endpoint', () => {
    const localizedFeeds = [
      { path: '/ja/feed.xml', rewrittenPath: '/feed.xml' },
      { path: '/ar/feeds/topics.xml', rewrittenPath: '/feeds/topics.xml' },
      { path: '/de/feeds/chats.xml', rewrittenPath: '/feeds/chats.xml' },
    ];

    for (const { path, rewrittenPath } of localizedFeeds) {
      expect(
        unstable_doesMiddlewareMatch({
          config,
          nextConfig: {},
          url: `https://claw.example${path}`,
        }),
      ).toBe(true);
      expect(middleware(buildRequest(path)).headers.get('x-middleware-rewrite')).toBe(
        `https://claw.example${rewrittenPath}`,
      );
    }
  });

  it('does not upgrade subresources when serving an HTTP origin', () => {
    const response = middleware(new NextRequest(new URL('/en/contact', 'http://localhost:3000')));

    expect(response.headers.get('content-security-policy')).not.toContain(
      'upgrade-insecure-requests',
    );
  });
});
