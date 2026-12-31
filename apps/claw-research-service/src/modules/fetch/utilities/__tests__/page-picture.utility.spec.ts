import { describe, expect, it } from 'vitest';

import { pagePictureUrl } from '../page-picture.utility';

const PAGE = 'https://news.example/2026/story';
const named = (openGraph: Record<string, string>, twitterCard: Record<string, string> = {}) =>
  pagePictureUrl({ openGraph, twitterCard } as never, PAGE);

describe('pagePictureUrl', () => {
  it.each([
    ['og:image', { image: 'https://cdn.example/a.jpg' }, {}, 'https://cdn.example/a.jpg'],
    [
      'the secure address first',
      { image: 'http://x.example/a', 'image:secure_url': 'https://x.example/a' },
      {},
      'https://x.example/a',
    ],
    [
      'twitter:image when there is no og:image',
      {},
      { image: 'https://t.example/b.png' },
      'https://t.example/b.png',
    ],
    ['a relative address', { image: '/img/a.jpg' }, {}, 'https://news.example/img/a.jpg'],
    [
      'a protocol-relative address',
      { image: '//cdn.example/a.jpg' },
      {},
      'https://cdn.example/a.jpg',
    ],
    [
      'an address with entities',
      { image: 'https://cdn.example/a?w=1&amp;h=2' },
      {},
      'https://cdn.example/a?w=1&h=2',
    ],
    [
      'the next one when the first cannot be used',
      { image: 'data:image/png;base64,AA' },
      { image: 'https://t.example/b.png' },
      'https://t.example/b.png',
    ],
  ])('reads %s', (_label, openGraph, twitterCard, expected) => {
    expect(named(openGraph as never, twitterCard as never)).toBe(expected);
  });

  it.each([
    'javascript:alert(1)',
    'java&#115;cript:alert(1)',
    'data:image/svg+xml,<svg/>',
    'file:///etc/passwd',
    'https://user:pw@cdn.example/a.jpg',
    `https://cdn.example/${'a'.repeat(2_100)}`,
    'http://[broken',
    '   ',
  ])('refuses %s', (image) => {
    expect(named({ image })).toBeNull();
  });

  it('answers null for a page without metadata', () => {
    expect(pagePictureUrl(undefined, PAGE)).toBeNull();
  });
});
