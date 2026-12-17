import { Telescope } from 'lucide-react';

import { DeepResearchSourceRow } from '@/components/research/deep/chat/deep-research-source-row';
import { Button } from '@/components/ui/button';
import { DEEP_RESEARCH_SOURCES_PREVIEW } from '@/constants/deep-research-chat.constants';
import { DeepResearchChatStatus } from '@/enums/deep-research-chat.enum';
import { useTranslation } from '@/lib/i18n';
import type { DeepResearchReportCardProps } from '@/types/deep-research-chat.types';

/**
 * Above the report text: a partial notice, the coverage line, the Summarize button and the sources
 * with their labels. The report itself is the message body, drawn by the markdown renderer.
 */
export function DeepResearchReportCard({
  job,
  onSummarize,
  isSummarizing,
}: DeepResearchReportCardProps): React.ReactElement | null {
  const { t, locale } = useTranslation();
  if (job === null) {
    return null;
  }
  const sources = job.sources ?? [];
  const coverage = job.coverage;
  const languages =
    coverage === undefined ? '' : new Intl.ListFormat(locale).format(coverage.languages);
  return (
    <section
      aria-label={t('deepResearchChat.report.title')}
      data-testid="deep-research-report"
      className="mb-3 flex w-full min-w-0 flex-col gap-2 border-b pb-3"
    >
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <Telescope className="size-4 shrink-0" aria-hidden="true" />
        {t('deepResearchChat.report.title')}
      </h3>
      {job.status === DeepResearchChatStatus.COMPLETED_PARTIAL ? (
        <p role="note" className="border-warning/40 bg-warning/10 rounded-md border p-2 text-xs">
          {t('deepResearchChat.report.partial')}
        </p>
      ) : null}
      {coverage === undefined ? null : (
        <p className="text-muted-foreground text-xs" data-testid="deep-research-coverage">
          {t('deepResearchChat.report.coverage', {
            searches: coverage.searches,
            links: coverage.linksSeen,
            pages: coverage.pagesRead,
            notOpened: coverage.pagesNotOpened,
            languages: languages.length > 0 ? languages : t('deepResearchChat.report.noLanguages'),
          })}
        </p>
      )}
      <div>
        <Button variant="outline" size="sm" onClick={onSummarize} isLoading={isSummarizing}>
          {t('deepResearchChat.report.summarize')}
        </Button>
      </div>
      {sources.length > 0 ? (
        <details className="text-sm">
          <summary className="cursor-pointer font-medium">
            {t('deepResearchChat.report.sources', { count: sources.length })}
          </summary>
          <ol className="mt-2 flex flex-col gap-2 ps-1">
            {sources.slice(0, DEEP_RESEARCH_SOURCES_PREVIEW).map((source) => (
              <DeepResearchSourceRow key={source.index} source={source} />
            ))}
          </ol>
          {sources.length > DEEP_RESEARCH_SOURCES_PREVIEW ? (
            <details className="mt-2">
              <summary className="text-primary cursor-pointer text-xs">
                {t('deepResearchChat.report.showAll', { count: sources.length })}
              </summary>
              <ol
                className="mt-2 flex flex-col gap-2 ps-1"
                start={DEEP_RESEARCH_SOURCES_PREVIEW + 1}
              >
                {sources.slice(DEEP_RESEARCH_SOURCES_PREVIEW).map((source) => (
                  <DeepResearchSourceRow key={source.index} source={source} />
                ))}
              </ol>
            </details>
          ) : null}
        </details>
      ) : null}
    </section>
  );
}
