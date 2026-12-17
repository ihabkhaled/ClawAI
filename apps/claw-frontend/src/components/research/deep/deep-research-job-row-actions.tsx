import { FileDown, FileText, Loader2, MoreHorizontal, Square, Trash2 } from 'lucide-react';
import Link from 'next/link';

import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ROUTES } from '@/constants/routes.constants';
import { DeepResearchExportFormat } from '@/enums/deep-research-jobs.enum';
import type { DeepResearchJobRowActionsProps } from '@/types/deep-research-jobs.types';
import { isCancellableDeepJob } from '@/utilities/deep-research-jobs.utility';

/** Open, and a menu with cancel (while it works), export and delete. */
export function DeepResearchJobRowActions({
  t,
  job,
  actions,
}: DeepResearchJobRowActionsProps): React.ReactElement {
  const busy =
    actions.cancellingId === job.id ||
    actions.deletingId === job.id ||
    actions.export.exportingId === job.id;
  const cancellable = isCancellableDeepJob(job) && !job.cancelRequested;
  return (
    <div className="flex items-center gap-1">
      <Button asChild variant="outline" size="sm">
        <Link
          href={`${ROUTES.DEEP_RESEARCH}/${encodeURIComponent(job.id)}`}
          data-testid={`deep-job-${job.id}-open`}
        >
          {t('deepResearchJobs.actions.open')}
        </Link>
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('deepResearchJobs.actions.more', { title: job.title })}
            data-testid={`deep-job-${job.id}-menu`}
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
            )}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          {cancellable ? (
            <DropdownMenuItem
              disabled={busy}
              data-testid={`deep-job-${job.id}-cancel`}
              onSelect={() => actions.cancel(job.id)}
            >
              <Square className="me-2 h-4 w-4" aria-hidden="true" />
              {t('deepResearchJobs.actions.cancel')}
            </DropdownMenuItem>
          ) : null}
          {job.hasReport ? (
            <>
              <DropdownMenuItem
                disabled={busy}
                data-testid={`deep-job-${job.id}-export-md`}
                onSelect={() => actions.export.exportJob(job.id, DeepResearchExportFormat.MARKDOWN)}
              >
                <FileText className="me-2 h-4 w-4" aria-hidden="true" />
                {t('deepResearchJobs.actions.exportMarkdown')}
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={busy}
                data-testid={`deep-job-${job.id}-export-pdf`}
                onSelect={() => actions.export.exportJob(job.id, DeepResearchExportFormat.PDF)}
              >
                <FileDown className="me-2 h-4 w-4" aria-hidden="true" />
                {t('deepResearchJobs.actions.exportPdf')}
              </DropdownMenuItem>
            </>
          ) : null}
          <DropdownMenuItem
            disabled={busy}
            className="text-destructive"
            data-testid={`deep-job-${job.id}-delete`}
            onSelect={() => actions.askDelete(job)}
          >
            <Trash2 className="me-2 h-4 w-4" aria-hidden="true" />
            {t('deepResearchJobs.actions.delete')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
