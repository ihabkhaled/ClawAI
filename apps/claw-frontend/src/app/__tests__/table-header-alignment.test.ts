import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * A `th` with no alignment of its own keeps the browser's `center`, which matches none of its
 * column's cells (seen on production on four admin tables, 2026-12-03). One base rule fixes every
 * raw header; a `text-end` or `text-center` utility still wins, because utilities sit in a later
 * layer. jsdom applies no cascade layers, so the rule is asserted as written; the browser spec
 * `tests/e2e/topbar-title-table-rtl.spec.ts` measures the result.
 */
const CSS = readFileSync(join(__dirname, '..', 'globals.css'), 'utf8').replaceAll(
  /\/\*[\s\S]*?\*\//gu,
  '',
);

describe('table header alignment', () => {
  it('makes a header cell follow its parent in the base layer', () => {
    expect(CSS).toMatch(/@layer base \{\s*th \{\s*text-align: inherit;\s*\}/u);
  });

  it('never gives a header cell the browser centre back', () => {
    expect(CSS).not.toMatch(/\bth\b[^{}]*\{[^}]*text-align:\s*(?:center|-webkit-center)/u);
  });
});
