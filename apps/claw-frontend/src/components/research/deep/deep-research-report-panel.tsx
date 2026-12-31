import { DeepResearchReportToolbar } from '@/components/research/deep/deep-research-report-toolbar';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { useDeepReport } from '@/hooks/research/use-deep-report';
import { useDeepResearchShareOffered } from '@/hooks/research/use-deep-research-share-offered';
import { MarkdownRenderer } from '@/lib/markdown';
import type { DeepResearchReportPanelProps } from '@/types/deep-research-report.types';
import { resolveTextDirection } from '@/utilities/text-direction.utility';

/** A written report: read it, pick a version or a language, edit it, download what is on screen. A source list alone is only read. */
export function DeepResearchReportPanel({
  t,
  jobId,
  written,
  isWritten,
}: DeepResearchReportPanelProps): React.ReactElement {
  const report = useDeepReport(jobId, written, isWritten);
  const { isLive } = useDeepResearchShareOffered(jobId);
  return (
    <Card data-testid="deep-detail-report">
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-2">
        <div>
          <CardTitle>{t('deepResearchJobs.detail.report')}</CardTitle>
          <CardDescription>{t('deepResearchJobs.detail.reportNote')}</CardDescription>
        </div>
        {isWritten ? <DeepResearchReportToolbar t={t} report={report} /> : null}
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {report.errorKey === null ? null : (
          <p className="text-destructive text-sm" role="alert">
            {t(report.errorKey)}
          </p>
        )}
        {report.isEditing ? (
          <>
            <Textarea
              className="min-h-96 font-mono text-sm"
              dir={resolveTextDirection(report.draft)}
              aria-label={t('deepResearchJobs.report.editLabel')}
              data-testid="deep-report-draft"
              value={report.draft}
              onChange={(event) => report.changeDraft(event.target.value)}
            />
            {isLive ? (
              <p className="text-destructive text-sm" role="alert">
                {t('deepResearchShare.savePublishes')}
              </p>
            ) : null}
            <div className="flex gap-2">
              <Button
                size="sm"
                disabled={report.isSaving || report.draft.trim() === ''}
                data-testid="deep-report-save"
                onClick={report.save}
              >
                {t('deepResearchJobs.report.save')}
              </Button>
              <Button variant="outline" size="sm" onClick={report.cancelEdit}>
                {t('deepResearchJobs.report.cancel')}
              </Button>
            </div>
          </>
        ) : (
          <div
            className="min-w-0 break-words"
            dir={resolveTextDirection(report.content)}
            data-testid="deep-detail-markdown"
          >
            <MarkdownRenderer content={report.content} />
          </div>
        )}
      </CardContent>
    </Card>
  );
}
