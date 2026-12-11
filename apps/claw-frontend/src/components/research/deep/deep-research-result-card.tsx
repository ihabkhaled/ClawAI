import { DeepResearchReportView } from '@/components/research/deep/deep-research-report-view';
import { EvidenceViewer } from '@/components/research/evidence-viewer';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { DeepResearchResultCardProps } from '@/types/deep-research.types';

/** The finished evidence bundle, and a new chat that can read its sources. */
export function DeepResearchResultCard({
  t,
  locale,
  job,
  isAttaching,
  onUseInChat,
}: DeepResearchResultCardProps): React.ReactElement | null {
  if (job.bundle === null) {
    return null;
  }
  return (
    <Card data-testid="deep-research-result">
      <CardHeader>
        <CardTitle>{t('deepResearch.result.title')}</CardTitle>
        <CardDescription>{t('deepResearch.result.chatHint')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {job.report ? <DeepResearchReportView t={t} report={job.report} /> : null}
        <Button
          className="self-start"
          data-testid="deep-use-in-chat"
          disabled={isAttaching}
          onClick={() => onUseInChat(job)}
        >
          {isAttaching
            ? t('deepResearch.actions.openingChat')
            : t('deepResearch.actions.useInChat')}
        </Button>
        <EvidenceViewer bundle={job.bundle} t={t} locale={locale} />
      </CardContent>
    </Card>
  );
}
