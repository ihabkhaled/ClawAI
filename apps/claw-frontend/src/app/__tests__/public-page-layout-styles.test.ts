import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const CSS = readFileSync(join(__dirname, '..', 'globals.css'), 'utf8').replaceAll('\r\n', '\n');

/** The declarations of the rule whose selector text is exactly `selector`. */
function ruleBody(selector: string): string {
  const start = CSS.indexOf(`${selector} {`);
  return start === -1 ? '' : CSS.slice(start, CSS.indexOf('}', start));
}

const TALL = ':is(:lang(hi), :lang(th), :lang(ar), :lang(fa)) :is(h1, h2, h3, h4)';
const CJK = ':is(:lang(ja), :lang(zh)) :is(h1, h2, h3, h4)';

describe('public page layout styles', () => {
  // Devanagari, Thai and Arabic-script marks ran into the next line at the Latin display line height.
  it('gives headings in tall scripts room between lines and no negative tracking', () => {
    expect(ruleBody(TALL)).toContain('line-height: 1.4;');
    expect(ruleBody(TALL)).toContain('letter-spacing: normal;');
    expect(ruleBody(CJK)).toContain('line-height: 1.25;');
  });

  // Unlayered on purpose: inside a layer, a `leading-tight` or `text-5xl` utility would win again.
  it('keeps the script rules outside every cascade layer', () => {
    const before = CSS.slice(0, CSS.indexOf(`${TALL} {`));
    const depth = before.split('{').length - before.split('}').length;
    expect(depth).toBe(0);
  });

  it('spaces whatever follows a section heading, without beating a class of its own', () => {
    expect(ruleBody(':where(.editorial-comparison__section) > * + *')).toContain(
      'margin-block-start: 1.5rem;',
    );
  });
});
