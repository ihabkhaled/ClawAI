'use client';

import { Search } from 'lucide-react';

import { EmptyState } from '@/components/common/empty-state';
import { LoadingSpinner } from '@/components/common/loading-spinner';
import { PageHeader } from '@/components/common/page-header';
import { EvidenceViewer } from '@/components/research/evidence-viewer';
import { ResearchNoticeLine } from '@/components/research/research-notice-line';
import { Badge } from '@/components/ui/badge';
import { RESEARCH_RUN_SNIPPET_PREVIEW_CHARS } from '@/constants/research.constants';
import { ResearchRunStatus } from '@/enums/research-run.enum';
import { useResearchRuns } from '@/hooks/research/use-research-runs';
import { useTranslation } from '@/lib/i18n';
import type { ResearchEvidenceBundle } from '@/types';
import {
  formatResearchRunDate,
  researchRunStatusLabel,
  researchRunWorkflowLabel,
} from '@/utilities/research-run.utility';
import { describeResearchWarning } from '@/utilities/research-warning.utility';
import { resolveTextDirection } from '@/utilities/text-direction.utility';

export default function ResearchRunsPage(): React.ReactElement {
  const { t, locale } = useTranslation();
  const { runs, isLoading, isError } = useResearchRuns(30);

  return (
    <div className="max-w-full min-w-0 space-y-6 overflow-hidden">
      <PageHeader title={t('research.runs.title')} description={t('research.runs.description')} />
      {isLoading ? <LoadingSpinner label={t('common.loading')} /> : null}
      {isError ? (
        <div className="border-destructive/40 bg-destructive/10 text-destructive rounded border p-4 text-sm">
          {t('research.runs.loadFailed')}
        </div>
      ) : null}
      {!isLoading && !isError && runs.length === 0 ? (
        <EmptyState
          icon={Search}
          title={t('research.runs.emptyTitle')}
          description={t('research.runs.emptyDescription')}
        />
      ) : null}
      {!isLoading && runs.length > 0 ? (
        <div className="flex flex-col gap-4">
          {runs.map((run) => (
            <div
              key={run.id}
              className="flex max-w-full min-w-0 flex-col gap-2 overflow-hidden rounded border p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <Badge variant="outline">{researchRunWorkflowLabel(run.workflow, t)}</Badge>
                  <Badge
                    variant={run.status === ResearchRunStatus.COMPLETED ? 'default' : 'secondary'}
                  >
                    {researchRunStatusLabel(run.status, t)}
                  </Badge>
                  <span className="text-muted-foreground text-xs">
                    {formatResearchRunDate(run.startedAt, locale)}
                  </span>
                </div>
                <code className="text-muted-foreground touch:text-xs max-w-full text-[10px] break-all">
                  {run.id}
                </code>
              </div>
              <p
                dir={resolveTextDirection(run.intent) ?? 'auto'}
                className="text-sm font-medium break-words"
              >
                {run.intent}
              </p>
              {run.errorMessage !== null ? (
                <p className="text-destructive text-xs [overflow-wrap:anywhere]">
                  <ResearchNoticeLine {...describeResearchWarning(run.errorMessage, t)} />
                </p>
              ) : null}
              {'items' in run.bundle ? (
                <EvidenceViewer
                  bundle={run.bundle as ResearchEvidenceBundle}
                  t={t}
                  locale={locale}
                  maxSnippetChars={RESEARCH_RUN_SNIPPET_PREVIEW_CHARS}
                />
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
