import { globSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

// A marketing page's "open" button uses a `*_PORTAL_PATH` constant, a plain string no compiler checks against the
// app's routes. The Deep research one named its API path instead of its page (2026-12-17): the button would have
// led to a 404, and a unit test that repeated the same string agreed with it.

const SRC = resolve(__dirname, '../..');
const normalise = (path: string): string => path.replaceAll('\\', '/');

/** Every page address of the app, with the route groups such as `(portal)` taken out. */
const pages = new Set(
  globSync('app/**/page.tsx', { cwd: SRC }).map((file) =>
    normalise(file)
      .replace(/^app/u, '')
      .replace(/\/page\.tsx$/u, '')
      .replaceAll(/\/\([^)]+\)/gu, ''),
  ),
);

// Loaded while the file is collected, not inside the test: on a busy machine these imports outlast one test's time limit.
const links: [string, string][] = [];
for (const file of globSync('constants/*marketing*.constants.ts', { cwd: SRC }).map(normalise)) {
  const constants = (await import(resolve(SRC, file))) as Record<string, unknown>;
  for (const [name, value] of Object.entries(constants)) {
    if (name.endsWith('_PORTAL_PATH') && typeof value === 'string') {
      links.push([name, value]);
    }
  }
}

describe('marketing links into the app', () => {
  it('open a page that exists', () => {
    expect(links.length).toBeGreaterThanOrEqual(2);
    expect(links.filter(([, path]) => !pages.has(path.split(/[?#]/u)[0] ?? ''))).toEqual([]);
  });
});
