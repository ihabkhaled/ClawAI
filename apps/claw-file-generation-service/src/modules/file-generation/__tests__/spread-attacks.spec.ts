import { describe, expect, it } from 'vitest';

import { BlockKind } from '../enums/document-node.enum';
import { FileRenderErrorCode } from '../enums/file-render-error-code.enum';
import {
  documentMeta,
  inlineText,
  parseMarkdownDocument,
} from '../utilities/markdown-document.utility';
import { buildDeck } from '../utilities/pptx-deck.utility';
import { sheetsFor } from '../utilities/xlsx-workbook.utility';

// More than a call can pass as arguments (about 120,000), and inside the 1,000,000 characters a
// created file may be made from.
const MANY = 200_000;

describe('lists a user sizes are never spread into a call', () => {
  it('reads a link with 200,000 children whose address is not a web address', () => {
    const inside = '*a* '.repeat(MANY / 2);

    const blocks = parseMarkdownDocument(`[${inside}](page.html)`);

    const [paragraph] = blocks;
    expect(paragraph?.kind).toBe(BlockKind.PARAGRAPH);
    expect(
      paragraph !== undefined && 'content' in paragraph ? inlineText(paragraph.content) : '',
    ).toContain('a');
  });

  it('puts a list of 200,000 items in a workbook without crashing', () => {
    const blocks = parseMarkdownDocument(`# T\n\n${'- x\n'.repeat(MANY)}`);

    const sheets = sheetsFor(blocks, documentMeta(blocks, null));

    expect(sheets.at(-1)?.rows.length).toBeGreaterThanOrEqual(MANY);
  });

  it('refuses a deck of a list of 200,000 items as too many slides, not as a crash', async () => {
    const blocks = parseMarkdownDocument(`# T\n\n## S\n\n${'- x\n'.repeat(MANY)}`);

    const result = await buildDeck(blocks, documentMeta(blocks, null)).catch(
      (error: unknown) => error,
    );

    expect(result).toMatchObject({ code: FileRenderErrorCode.LIMIT_EXCEEDED });
  });
});
