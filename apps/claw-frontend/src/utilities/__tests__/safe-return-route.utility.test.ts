import { describe, expect, it } from 'vitest';

import {
  buildReturnTo,
  resolveLoginReturn,
  safeReturnRoute,
} from '@/utilities/safe-return-route.utility';

describe('safeReturnRoute', () => {
  it('preserves the local VS Code approval path after login', () => {
    expect(safeReturnRoute('/authorize/vscode?requestId=request-1')).toBe(
      '/authorize/vscode?requestId=request-1',
    );
  });

  it.each([null, 'https://evil.example', '//evil.example', '/\\evil.example', ' /billing'])(
    'falls back to chat for unsafe return route %s',
    (value) => {
      expect(safeReturnRoute(value)).toBe('/chat');
    },
  );

  // Open redirect, 2026-11-28: what `?returnTo=/%09/evil.example` decodes to. A browser drops the tab, CR or LF and
  // reads the protocol-relative "//evil.example".
  it.each(['%09', '%0A', '%0D', '%00', '%7F'])(
    'refuses a control character (%s) that would hide a protocol-relative address',
    (encoded) => {
      const decoded = new URLSearchParams(`returnTo=/${encoded}/evil.example`).get('returnTo');
      expect(safeReturnRoute(decoded)).toBe('/chat');
      expect(resolveLoginReturn(decoded, '')).toBe('/chat');
    },
  );

  it('refuses a route whose path resolves to a protocol-relative address', () => {
    expect(safeReturnRoute('/..//evil.example')).toBe('/chat');
  });

  it('still allows spaces and non-Latin text inside an on-site route', () => {
    expect(safeReturnRoute('/threads?q=a b')).toBe('/threads?q=a b');
    expect(safeReturnRoute('/threads/دليل')).toBe('/threads/دليل');
  });
});

describe('return address fragments', () => {
  const review = '/threads/review/pub-1';

  it('carries the deep-link fragment exactly once', () => {
    expect(buildReturnTo(review, '', '#change-request-X')).toBe(`${review}#change-request-X`);
    expect(buildReturnTo(review, 'a=1', '#change-request-X#change-request-X')).toBe(
      `${review}?a=1#change-request-X`,
    );
    expect(buildReturnTo(review, '', '')).toBe(review);
    expect(buildReturnTo(review, '', '#')).toBe(review);
  });

  it('collapses a doubled fragment in a stored returnTo', () => {
    expect(safeReturnRoute(`${review}#change-request-X#change-request-X`)).toBe(
      `${review}#change-request-X`,
    );
  });

  it('restores the page fragment the browser kept when returnTo lost it', () => {
    expect(resolveLoginReturn(review, '#change-request-X')).toBe(`${review}#change-request-X`);
    expect(resolveLoginReturn(`${review}#change-request-X`, '#change-request-X')).toBe(
      `${review}#change-request-X`,
    );
    expect(resolveLoginReturn(null, '#change-request-X')).toBe('/chat');
    expect(resolveLoginReturn(review, '')).toBe(review);
  });
});
