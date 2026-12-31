'use client';

import { Loader2 } from 'lucide-react';
import Link from 'next/link';

import { PublicMarkdownRenderer } from '@/components/chat-shares/public-markdown-renderer';
import { Button } from '@/components/ui/button';
import { ROUTES } from '@/constants';
import { PUBLIC_REPORT_MAX_RENDER_CHARS } from '@/constants/public-share-render.constants';
import { useMathPlugins } from '@/hooks/common/use-math-plugins';
import { useSharedReportTranslation } from '@/hooks/research/use-shared-report-translation';
import { SUPPORTED_LOCALES } from '@/lib/i18n/i18n.constants';
import type { DeepResearchSharedReportBodyProps } from '@/types/deep-research-share.types';
import { preparePublicMath } from '@/utilities/markdown-math.utility';
import { resolveTextDirection } from '@/utilities/text-direction.utility';

/** The shared report's text, with the language choice of a public Thread for signed-in readers. */
export function DeepResearchSharedReportBody({
  t,
  token,
  view,
}: DeepResearchSharedReportBodyProps): React.ReactElement {
  const translation = useSharedReportTranslation(token, view);
  const mathPlugins = useMathPlugins(preparePublicMath(translation.content).hasMath);
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {translation.canChoose ? (
        <div className="flex flex-wrap items-center gap-3">
          <label className="text-muted-foreground flex items-center gap-2 text-sm">
            <span>{t('deepResearchJobs.report.languageLabel')}</span>
            <select
              className="border-border bg-background text-foreground rounded-md border px-2 py-1 text-sm"
              data-testid="deep-shared-language"
              value={translation.locale ?? ''}
              onChange={(event) => translation.chooseLocale(event.target.value)}
            >
              <option value="">{t('deepResearchJobs.report.original')}</option>
              {SUPPORTED_LOCALES.map((entry) => (
                <option key={entry.locale} value={entry.locale} lang={entry.locale}>
                  {entry.label}
                </option>
              ))}
            </select>
          </label>
          {translation.isTranslating ? (
            <span className="text-muted-foreground flex items-center gap-1 text-xs" role="status">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              {t('deepResearchJobs.report.translating')}
            </span>
          ) : null}
          {translation.isTranslated ? (
            <p className="text-muted-foreground text-sm">
              {t('deepResearchShare.translatedNotice')}{' '}
              <Button
                type="button"
                variant="link"
                className="h-auto p-0"
                onClick={() => translation.chooseLocale('')}
              >
                {t('threadTranslation.showOriginal')}
              </Button>
            </p>
          ) : null}
        </div>
      ) : null}
      {translation.isOffered && !translation.canChoose ? (
        <p className="text-muted-foreground text-sm">
          <Link href={ROUTES.LOGIN} className="underline">
            {t('deepResearchShare.signInToTranslate')}
          </Link>
        </p>
      ) : null}
      {translation.errorKey === null ? null : (
        <p role="alert" className="text-destructive text-sm">
          {t(translation.errorKey)}
        </p>
      )}
      <div
        className="min-w-0 break-words"
        dir={resolveTextDirection(translation.content)}
        data-testid="deep-shared-report"
      >
        <PublicMarkdownRenderer
          content={translation.content}
          mathPlugins={mathPlugins}
          maxChars={PUBLIC_REPORT_MAX_RENDER_CHARS}
          truncatedLabel={t('deepResearchShare.truncated')}
          tableLabels={{
            shortened: t('markdownTable.shortened'),
            hidden: t('markdownTable.hidden'),
            download: t('markdownTable.download'),
          }}
        />
      </div>
    </div>
  );
}
