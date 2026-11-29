import { MARKDOWN_TABLE_SILENT_MARKER_INDEX } from '@/constants/markdown-table.constants';
import type {
  ShortenedTableHastNode,
  ShortenedTablePluginOptions,
} from '@/types/markdown-table.types';
import { tableMarker } from '@/utilities/markdown-table-cut.utility';

/** The text of a node that is a placeholder: the bare text, or a paragraph holding only it. */
function markerTextOf(node: ShortenedTableHastNode): string | undefined {
  if (node.type === 'text') {
    return node.value?.trim();
  }
  const only = node.tagName === 'p' && node.children?.length === 1 ? node.children[0] : undefined;
  return only?.type === 'text' ? only.value?.trim() : undefined;
}

function visit(
  node: ShortenedTableHastNode,
  byMarker: ReadonlyMap<string, ShortenedTableHastNode>,
): void {
  const children = node.children ?? [];
  for (const [index, child] of children.entries()) {
    const marker = markerTextOf(child);
    const replacement = marker === undefined ? undefined : byMarker.get(marker);
    if (replacement === undefined) {
      visit(child, byMarker);
      continue;
    }
    children[index] = replacement;
  }
}

/**
 * rehype plugin: swaps each placeholder left by `shortenMarkdownTables` for an element that
 * carries the note's data. Runs AFTER `rehype-sanitize`, so only this plugin can set that data.
 */
export function rehypeShortenedTables({
  tables,
  labels,
}: ShortenedTablePluginOptions): (tree: ShortenedTableHastNode) => void {
  return (tree) => {
    const byMarker = new Map<string, ShortenedTableHastNode>(
      tables.map((table, index) => [
        tableMarker(index),
        {
          type: 'element',
          tagName: 'div',
          properties: {},
          data: { shortenedTable: table, shortenedLabels: labels },
          children: [],
        },
      ]),
    );
    byMarker.set(tableMarker(MARKDOWN_TABLE_SILENT_MARKER_INDEX), { type: 'text', value: '' });
    visit(tree, byMarker);
  };
}
