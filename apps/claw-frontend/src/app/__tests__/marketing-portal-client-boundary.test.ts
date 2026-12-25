import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const read = (layout: string): string => readFileSync(join(__dirname, '..', layout), 'utf8');

/** The modules a server layout imports by name from our own source. */
const imported = (layout: string): string[] =>
  [...read(layout).matchAll(/from '(@\/(?:components|lib)\/[^']+)'/gu)].map(
    (match) => match[1] ?? '',
  );

describe('public and portal layouts share no client entry', () => {
  // One client module named by both server layouts put the whole portal script on every public page.
  it('keeps the currency provider behind an entry of its own on the public side', () => {
    const portal = new Set(imported('(portal)/layout.tsx'));
    const shared = imported('(marketing)/layout.tsx').filter((path) => portal.has(path));

    expect(shared).toEqual(['@/lib/display-currency/fetch-display-currency-context']);
  });
});
