import { Loader2, Pencil } from 'lucide-react';

import { AnswerExportMenu } from '@/components/chat/answer-export-menu';
import { Button } from '@/components/ui/button';
import { SUPPORTED_LOCALES } from '@/lib/i18n/i18n.constants';
import type { DeepResearchReportToolbarProps } from '@/types/deep-research-report.types';

/** Version, language, edit and "download as" for the report on screen. */
export function DeepResearchReportToolbar({
  t,
  report,
}: DeepResearchReportToolbarProps): React.ReactElement {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {report.versions.length > 1 ? (
        <select
          className="bg-background h-8 rounded-md border px-2 text-sm"
          aria-label={t('deepResearchJobs.report.versionLabel')}
          data-testid="deep-report-version"
          value={report.chosenVersion}
          onChange={(event) => report.chooseVersion(Number(event.target.value))}
        >
          {report.versions.map((revision) => (
            <option key={revision} value={revision}>
              {revision === 0
                ? t('deepResearchJobs.report.written')
                : t('deepResearchJobs.report.version', { number: revision })}
            </option>
          ))}
        </select>
      ) : null}
      {report.canTranslate ? (
        <select
          className="bg-background h-8 rounded-md border px-2 text-sm"
          aria-label={t('deepResearchJobs.report.languageLabel')}
          data-testid="deep-report-language"
          value={report.locale ?? ''}
          onChange={(event) => report.chooseLocale(event.target.value)}
        >
          <option value="">{t('deepResearchJobs.report.original')}</option>
          {SUPPORTED_LOCALES.map((entry) => (
            <option key={entry.locale} value={entry.locale} lang={entry.locale}>
              {entry.label}
            </option>
          ))}
        </select>
      ) : null}
      {report.isTranslating ? (
        <span className="text-muted-foreground flex items-center gap-1 text-xs" role="status">
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          {t('deepResearchJobs.report.translating')}
        </span>
      ) : null}
      {report.isEditing ? null : (
        <Button variant="ghost" size="sm" data-testid="deep-report-edit" onClick={report.startEdit}>
          <Pencil className="me-1 h-3.5 w-3.5" aria-hidden="true" />
          {t('deepResearchJobs.report.edit')}
        </Button>
      )}
      <AnswerExportMenu content={report.content} t={t} />
    </div>
  );
}
