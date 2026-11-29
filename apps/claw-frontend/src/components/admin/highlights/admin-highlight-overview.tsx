import { Button } from '@/components/ui/button';
import type { AdminHighlightSectionProps } from '@/types/highlight-admin.types';
import { adminHighlightOverviewCards } from '@/utilities/highlight-admin-view.utility';

/** Jobs, disk, YouTube uploads and platform cost today. */
export function AdminHighlightOverview({
  controller,
}: AdminHighlightSectionProps): React.ReactElement {
  const { t, locale, overview } = controller;
  return (
    <section aria-labelledby="admin-highlight-overview" className="flex flex-col gap-3">
      <h2 id="admin-highlight-overview" className="text-base font-semibold">
        {t('highlights.admin.overviewTitle')}
      </h2>
      {controller.isOverviewLoading ? (
        <p className="text-muted-foreground text-sm">{t('highlights.admin.loading')}</p>
      ) : null}
      {controller.isOverviewError ? (
        <div role="alert" className="flex flex-wrap items-center gap-3">
          <p className="text-destructive text-sm">{t('highlights.admin.error')}</p>
          <Button variant="outline" size="sm" onClick={controller.retryOverview}>
            {t('common.retry')}
          </Button>
        </div>
      ) : null}
      {overview === null ? null : (
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {adminHighlightOverviewCards(overview, t, locale).map((card) => (
            <div key={card.labelKey} className="border-border bg-card rounded-lg border p-3">
              <dt className="text-muted-foreground text-xs">{t(card.labelKey)}</dt>
              <dd className="text-lg font-semibold break-words">
                <bdi>{card.value}</bdi>
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
