import { describe, expect, it } from 'vitest';

import { extractPageContent } from '../page-content.utility';

// 2026-11-29: a fetched page of repeated "<" made extraction quadratic, and 5,000 nested tags held
// the article reader for two minutes before it crashed. The fetch limit is 2 MB and the service has
// one thread, so one page stopped it. Each page below must extract in under a second.
const BUDGET_MS = 1000;
const SIZE = 400_000;
const repeated = (piece: string, size = SIZE): string =>
  piece.repeat(Math.ceil(size / piece.length));

describe('extraction time on hostile pages', () => {
  it.each([
    ['unclosed angle brackets', repeated('<')],
    ['unclosed script tags', repeated('<script>')],
    ['unclosed title tags', repeated('<title>')],
    ['unfinished anchors', repeated('<a ')],
    ['unfinished meta tags', repeated('<meta ')],
    ['unfinished link tags', repeated('<link ')],
    ['unclosed JSON-LD blocks', repeated('<script type="application/ld+json">')],
    ['letters and brackets', `<p>${repeated('a<')}`],
    ['unclosed comments', repeated('<!--')],
    ['deeply nested blocks', repeated('<div>', 25_000)],
    ['one anchor with many hrefs', `<a ${repeated('href="')}>`],
    ['one link with a huge address', `<a href="https://x.example.com${repeated('/')}a">x</a>`],
    [
      'deeply nested page data',
      `<script type="application/json">${'['.repeat(100_000)}${']'.repeat(100_000)}</script>`,
    ],
  ])(
    '%s',
    (_name, hostile) => {
      const started = performance.now();
      extractPageContent(`<html><body>${hostile}`, 'https://example.com/page');
      expect(performance.now() - started).toBeLessThan(BUDGET_MS);
    },
    120_000,
  );
});
