import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { HighlightMaybeRow } from '@/components/highlights/highlight-maybe-row';
import { Button } from '@/components/ui/button';
import { useHighlightMaybes } from '@/hooks/highlights/use-highlight-maybes';
import type { HighlightMaybeSectionProps } from '@/types/highlight-component.types';

/**
 * The moments that scored below the quality bar, shown under the clips when the job has places
 * left. Nothing is made for them until the user picks one; it is then made and charged like any
 * other clip (owner decision 8).
 */
export function HighlightMaybeSection({
  job,
  allowNewWork,
}: HighlightMaybeSectionProps): React.ReactElement | null {
  const maybes = useHighlightMaybes(job, allowNewWork);
  const { t } = maybes;
  if (!allowNewWork) {
    return null;
  }
  if (maybes.isError) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-2">
        <p className="text-destructive text-sm">{t('highlights.maybe.loadError')}</p>
        <Button variant="outline" size="sm" onClick={maybes.refresh}>
          {t('common.retry')}
        </Button>
      </div>
    );
  }
  if (maybes.items.length === 0) {
    return null;
  }
  return (
    <section aria-labelledby="highlight-maybes-title" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 id="highlight-maybes-title" className="text-base font-semibold">
          {t('highlights.maybe.title')}
        </h2>
        <p className="text-muted-foreground text-sm">{t('highlights.maybe.description')}</p>
        {maybes.canPick ? null : (
          <p role="status" className="text-muted-foreground text-sm">
            {t(maybes.isBusy ? 'highlights.maybe.busy' : 'highlights.maybe.locked')}
          </p>
        )}
      </div>
      <ul className="flex flex-col gap-3">
        {maybes.items.map((item) => (
          <HighlightMaybeRow
            key={item.id}
            item={item}
            canPick={maybes.canPick}
            isBusy={maybes.isBusy}
            priceText={maybes.priceText}
            t={t}
            onPick={maybes.askPick}
          />
        ))}
      </ul>
      <ConfirmDialog
        open={maybes.confirming !== null}
        onOpenChange={(open) => (open ? undefined : maybes.dismiss())}
        title={t('highlights.maybe.confirmTitle')}
        description={maybes.confirmDescription}
        confirmLabel={t('highlights.maybe.confirm')}
        cancelLabel={t('common.cancel')}
        onConfirm={maybes.confirm}
        destructive={false}
        isConfirming={maybes.isPicking}
      />
    </section>
  );
}
