'use client';

import { Download } from 'lucide-react';
import type { ReactElement } from 'react';

import { Button } from '@/components/ui/button';
import { useShortenedTableDownload } from '@/hooks/markdown/use-shortened-table-download';
import type { ShortenedTableNoticeProps } from '@/types/markdown-table.types';
import { shortenedTableMessage } from '@/utilities/markdown-table-export.utility';
import { resolveTextDirection } from '@/utilities/text-direction.utility';

/** Says a table was shortened and offers the whole of it. It takes its words as props. */
export function ShortenedTableNotice({ table, labels }: ShortenedTableNoticeProps): ReactElement {
  const download = useShortenedTableDownload(table.sources);
  const message = shortenedTableMessage(table, labels);
  return (
    <div
      role="note"
      dir={resolveTextDirection(message)}
      data-testid="shortened-table-notice"
      className="border-border bg-muted/40 text-muted-foreground my-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-start text-xs not-italic"
    >
      <span className="min-w-0 break-words">{message}</span>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="touch:min-h-11 shrink-0"
        onClick={download}
      >
        <Download className="size-3.5" aria-hidden="true" />
        {labels.download}
      </Button>
    </div>
  );
}
