'use client';

import { Link2Off } from 'lucide-react';

import { PublicMarkdownRenderer } from '@/components/chat-shares/public-markdown-renderer';
import { EmptyState } from '@/components/common/empty-state';
import { LoadingSpinner } from '@/components/common/loading-spinner';
import { DEEP_SHARE_STATE_KEYS } from '@/constants/deep-research-share.constants';
import { useDeepResearchSharedReport } from '@/hooks/research/use-deep-research-shared-report';
import { useTranslation } from '@/lib/i18n';
import { resolveTextDirection } from '@/utilities/text-direction.utility';

/** The read-only page behind a private link: the report, how far the research is, and its sources. */
export function DeepResearchSharedView(): React.ReactElement {
  const { t, locale } = useTranslation();
  const { view, isLoading, isNotFound, isError } = useDeepResearchSharedReport();
  if (isNotFound) {
    return (
      <EmptyState
        icon={Link2Off}
        title={t('deepResearchShare.notFoundTitle')}
        description={t('deepResearchShare.notFoundDescription')}
      />
    );
  }
  return (
    <main className="mx-auto flex w-full max-w-3xl min-w-0 flex-col gap-4 p-4 md:p-6">
      <h1 className="text-2xl font-semibold">{t('deepResearchShare.heading')}</h1>
      {isLoading ? <LoadingSpinner label={t('common.loading')} /> : null}
      {isError ? (
        <p role="alert" className="text-destructive text-sm">
          {t('deepResearchShare.loadError')}
        </p>
      ) : null}
      {view === null ? null : (
        <>
          <div className="text-muted-foreground flex flex-wrap gap-3 text-sm">
            <span role="status" data-testid="deep-shared-state">
              {t(DEEP_SHARE_STATE_KEYS[view.state])}
            </span>
            <span>
              {t('deepResearchShare.progress', {
                read: view.pagesRead,
                found: view.sourcesFound,
              })}
            </span>
          </div>
          {view.expiresAt === null ? null : (
            <p className="text-muted-foreground text-xs">
              {t('deepResearchShare.until', {
                date: new Intl.DateTimeFormat(locale, {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                }).format(new Date(view.expiresAt)),
              })}
            </p>
          )}
          <p className="text-muted-foreground text-xs">
            {t(view.edited ? 'deepResearchShare.editedNote' : 'deepResearchShare.aiNote')}
          </p>
          {view.reportMarkdown === null ? (
            <p className="text-sm">{t('deepResearchShare.noReport')}</p>
          ) : (
            <div className="min-w-0 break-words" data-testid="deep-shared-report">
              <PublicMarkdownRenderer
                content={view.reportMarkdown}
                truncatedLabel={t('deepResearchShare.truncated')}
                tableLabels={{
                  shortened: t('markdownTable.shortened'),
                  hidden: t('markdownTable.hidden'),
                  download: t('markdownTable.download'),
                }}
              />
            </div>
          )}
          {view.sources.length === 0 ? null : (
            <section className="flex min-w-0 flex-col gap-2">
              <h2 className="text-lg font-semibold">{t('deepResearchShare.sources')}</h2>
              <ul className="flex flex-col gap-1 text-sm">
                {view.sources.map((source) => (
                  <li key={source.url} className="break-words" dir="auto">
                    {source.citationIndex === null ? null : `[${String(source.citationIndex)}] `}
                    <a
                      href={source.url}
                      target="_blank"
                      rel="noopener noreferrer nofollow ugc"
                      className="underline"
                      dir={resolveTextDirection(source.title ?? source.host)}
                    >
                      {source.title ?? source.host}
                    </a>
                    <span className="text-muted-foreground"> {source.host}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </main>
  );
}
