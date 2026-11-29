import type { ReactElement } from 'react';

import { ShortenedTableNotice } from '@/components/markdown/shortened-table-notice';
import type { ShortenedTableNodeData, ShortenedTableSlotProps } from '@/types/markdown-table.types';

/**
 * The `div` of the server-safe renderers (public shared chats, Thread articles): the words come
 * with the node, so this holds no hook and can render on the server.
 */
export function LabelledShortenedTableSlot({
  node,
  ...props
}: ShortenedTableSlotProps): ReactElement {
  const data = node?.data as ShortenedTableNodeData | undefined;
  return data?.shortenedTable === undefined || data.shortenedLabels === undefined ? (
    <div {...props} />
  ) : (
    <ShortenedTableNotice table={data.shortenedTable} labels={data.shortenedLabels} />
  );
}
