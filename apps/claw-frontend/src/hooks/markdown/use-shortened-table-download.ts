import { useCallback } from 'react';

import {
  MARKDOWN_TABLE_CSV_MIME,
  MARKDOWN_TABLE_DOWNLOAD_NAME,
} from '@/constants/markdown-table.constants';
import { saveBlobDownload } from '@/utilities/file-download.utility';
import { buildMarkdownTableCsv } from '@/utilities/markdown-table-export.utility';

/** Builds the CSV only when asked, in the browser, and hands it over as a download. */
export function useShortenedTableDownload(sources: readonly string[]): () => void {
  return useCallback(() => {
    saveBlobDownload(
      new Blob([buildMarkdownTableCsv(sources)], { type: MARKDOWN_TABLE_CSV_MIME }),
      MARKDOWN_TABLE_DOWNLOAD_NAME,
    );
  }, [sources]);
}
