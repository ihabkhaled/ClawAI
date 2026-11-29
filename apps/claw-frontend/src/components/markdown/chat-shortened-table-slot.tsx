import type { ReactElement } from 'react';

import { TranslatedShortenedTableNotice } from '@/components/markdown/translated-shortened-table-notice';
import type { ShortenedTableNodeData, ShortenedTableSlotProps } from '@/types/markdown-table.types';

/** The chat renderer's `div`: a shortened-table note where one was marked, a plain div otherwise. */
export function ChatShortenedTableSlot({ node, ...props }: ShortenedTableSlotProps): ReactElement {
  const data = node?.data as ShortenedTableNodeData | undefined;
  return data?.shortenedTable === undefined ? (
    <div {...props} />
  ) : (
    <TranslatedShortenedTableNotice table={data.shortenedTable} />
  );
}
