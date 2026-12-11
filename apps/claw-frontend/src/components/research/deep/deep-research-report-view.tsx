import { DEEP_RESEARCH_REPORT_STATUS_KEYS } from '@/constants/deep-research.constants';
import { DeepResearchReportStatus } from '@/enums/deep-research.enum';
import type { DeepResearchReportViewProps } from '@/types/deep-research.types';
import { resolveTextDirection } from '@/utilities/text-direction.utility';

/**
 * The AI-written report of a finished job. Model text is rendered as plain text only; every number
 * points at an entry of the source list below it.
 */
export function DeepResearchReportView({
  t,
  report,
}: DeepResearchReportViewProps): React.ReactElement {
  if (report.status !== DeepResearchReportStatus.READY) {
    return (
      <p role="status" className="text-muted-foreground text-sm" data-testid="deep-report-status">
        {t(DEEP_RESEARCH_REPORT_STATUS_KEYS[report.status])}
      </p>
    );
  }
  return (
    <section className="flex min-w-0 flex-col gap-3 break-words" data-testid="deep-report">
      <h3 className="text-base font-semibold">{t('deepResearch.report.title')}</h3>
      <p className="text-muted-foreground text-xs">{t('deepResearch.report.note')}</p>
      {report.sections.map((section, sectionIndex) => (
        <div key={`${String(sectionIndex)}-${section.heading}`} className="flex flex-col gap-2">
          <h4 dir={resolveTextDirection(section.heading)} className="text-sm font-semibold">
            {section.heading}
          </h4>
          {section.paragraphs.map((paragraph, paragraphIndex) => (
            <p
              key={`${String(paragraphIndex)}-${paragraph.text}`}
              dir={resolveTextDirection(paragraph.text)}
              className="text-sm"
            >
              {paragraph.text}
              {paragraph.sources.map((source) => (
                <a
                  key={source}
                  href={`#deep-report-source-${String(source)}`}
                  className="text-primary ms-1 underline"
                >
                  [{source}]
                </a>
              ))}
            </p>
          ))}
        </div>
      ))}
      <h4 className="text-sm font-semibold">{t('deepResearch.report.sources')}</h4>
      <ol className="flex flex-col gap-1 text-sm">
        {report.sources.map((source) => (
          <li
            key={source.index}
            id={`deep-report-source-${String(source.index)}`}
            dir={resolveTextDirection(source.title)}
          >
            [{source.index}]{' '}
            <a
              href={source.url}
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary underline"
            >
              {source.title}
            </a>
          </li>
        ))}
      </ol>
    </section>
  );
}
