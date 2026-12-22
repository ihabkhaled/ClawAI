import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';

import { BlockKind } from '../enums/document-node.enum';
import type { TableBlock } from '../types/markdown-document.types';
import { tableRows } from '../utilities/document-table.utility';
import { documentMeta, parseMarkdownDocument } from '../utilities/markdown-document.utility';
import { buildWorkbook } from '../utilities/xlsx-workbook.utility';

const SMALL = '| a |\n| --- |\n| b |';

function table(): TableBlock {
  const found = parseMarkdownDocument(SMALL).find(
    (block): block is TableBlock => block.kind === BlockKind.TABLE,
  );
  if (found === undefined) {
    throw new Error('no table');
  }
  return found;
}

describe('a workbook Excel can open', () => {
  it('cuts a cell at the most characters Excel accepts', async () => {
    const markdown = `| a |\n| --- |\n| ${'x'.repeat(40_000)} |`;
    const blocks = parseMarkdownDocument(markdown);

    const workbook = await buildWorkbook(blocks, documentMeta(blocks, null));

    const sheet = await (
      await JSZip.loadAsync(workbook)
    )
      .file('xl/worksheets/sheet1.xml')
      ?.async('string');
    expect(sheet).toContain('x'.repeat(32_767));
    expect(sheet).not.toContain('x'.repeat(32_768));
  });

  it('writes a table far longer than a call can spread its rows', async () => {
    const small = table();
    const long: TableBlock = {
      ...small,
      rows: Array.from({ length: 200_000 }, () => small.rows[0]!),
    };

    expect(tableRows(long)).toHaveLength(200_001);
    const workbook = await buildWorkbook([long], documentMeta([long], null));

    expect(workbook.length).toBeGreaterThan(0);
  }, 60_000);
});
