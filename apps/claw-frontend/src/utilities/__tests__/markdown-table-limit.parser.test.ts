import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { describe, expect, it } from 'vitest';

import { shortenMarkdownTables } from '@/utilities/markdown-table-limit.utility';

/**
 * The scan models only part of CommonMark, so it is checked against the real parser: whatever
 * mix of quotes, lists, fences, HTML and tables comes out of it, the parser must never draw a
 * table past the limits. The generator is seeded, so a failure reproduces.
 */
const LIMITS = { maxBodyRows: 3, maxColumns: 3, maxDocumentCost: 24, maxNotices: 4 };
const FRAGMENTS = (
  '||||text|a%b|-%-|%a%b%|%--%--%|:-|a%b%c%d%e|-%-%-%-%-|%x%y%|x|%1%2%3%4%5%6%|```|~~~|````|``` js|```a`b|> ```|- ```|  ```|' +
  '    ```|> text|>|> a%b|> -%-|> %1%2%|- item|- a%b|  -%-|  %1%2%|  text|    a%b|    -%-|    %1%2%|1. one|2. two|-|*|1)|' +
  '   - sub|# head|---|***|===|<div>|</div>|<span>|<pre>|</pre>|<!--|-->|<!-- c -->|<a b="c">|<?x|?>|[^1]: note|[^1]: a%b|' +
  '[a]: /u|\ta%b|\t-%-|> - x|>   ```|  > q|- > q|> > a%b|> > -%-|a\\%b%c|      code|  a%b|   -%-|%:-:%:-%|- [ ] task|<div|' +
  '</div>x|<!--x-->y|1.\t tab|* * *|<br/>|</span>|%|%%|- %|<!DOCTYPE x|<![CDATA[|]]>|10. ten|+ plus|<br>|' +
  '<a href=x>|    [^1]: note|   [a]: /u|    :::'
)
  .split('|')
  .map((fragment) => fragment.replaceAll('%', '|'));

let seed = 1;
function random(bound: number): number {
  seed = (seed * 48_271) % 2_147_483_647;
  return seed % bound;
}

function randomTable(): string[] {
  const prefix = ['', '', '> ', '  ', '    ', '- ', '> > ', '\t'][random(8)] ?? '';
  const rest = prefix === '- ' ? '  ' : prefix;
  const columns = 1 + random(6);
  const rows = Array.from({ length: random(9) }, () => `${rest}${'|c'.repeat(1 + random(7))}|`);
  return [`${prefix}${'|h'.repeat(columns)}|`, `${rest}${'|-'.repeat(columns)}|`, ...rows];
}

function randomDocument(): string {
  const lines: string[] = [];
  const length = 3 + random(16);
  for (let index = 0; index < length; index += 1) {
    if (random(6) === 0) {
      lines.push(...randomTable());
      continue;
    }
    const indent = random(7) === 0 ? (['> ', '  ', '- ', '    ', '   ', ' '][random(6)] ?? '') : '';
    lines.push(`${indent}${FRAGMENTS[random(FRAGMENTS.length)] ?? ''}`);
  }
  return lines.join(random(20) === 0 ? '\r\n' : '\n');
}

function render(markdown: string): string {
  return renderToStaticMarkup(
    createElement(ReactMarkdown, { remarkPlugins: [remarkGfm] }, markdown),
  );
}

/** Whether any drawn table, or all of them together, is past the limits. */
function drawsTooMuch(markdown: string): boolean {
  const tables = render(markdown)
    .split('<table>')
    .slice(1)
    .map((part) => part.split('</table>')[0] ?? '');
  let cells = 0;
  for (const html of tables) {
    const rows = html.split('<tr>').length - 1;
    const columns = (html.split('</thead>')[0] ?? '').split(/<th[ >]/).length - 1;
    if (rows - 1 > LIMITS.maxBodyRows || columns > LIMITS.maxColumns) {
      return true;
    }
    cells += rows * columns;
  }
  return cells > LIMITS.maxDocumentCost;
}

describe('shortenMarkdownTables against the real parser', () => {
  it.each([1, 7, 2_026])(
    'never lets an oversized table through (seed %i)',
    (start) => {
      seed = start;
      const leaked: string[] = [];
      for (let index = 0; index < 1_500; index += 1) {
        const markdown = randomDocument();
        if (drawsTooMuch(shortenMarkdownTables(markdown, LIMITS).markdown)) {
          leaked.push(markdown);
        }
      }

      expect(leaked.slice(0, 3)).toEqual([]);
    },
    120_000,
  );

  it('leaves every fenced block exactly as written', () => {
    seed = 11;
    const changed: string[] = [];
    for (let index = 0; index < 600; index += 1) {
      const body = randomDocument().replaceAll('`', '').replaceAll('~', '');
      const wrapper = [
        ['```', ''],
        ['~~~~', ''],
        ['```', '> '],
        ['```', '  '],
      ][random(4)] ?? ['```', ''];
      const [fence = '```', prefix = ''] = wrapper;
      const lead = prefix === '  ' ? '- item\n\n' : '';
      const fenced = [fence, ...body.split(/\r?\n/), fence].map((line) => `${prefix}${line}`);
      const markdown = `${lead}${fenced.join('\n')}`;
      if (shortenMarkdownTables(markdown, LIMITS).markdown !== markdown) {
        changed.push(markdown);
      }
    }

    expect(changed.slice(0, 3)).toEqual([]);
  });
});
