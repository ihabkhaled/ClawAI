import { Plus } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { HighlightEnumSection } from '@/enums/highlight.enum';
import type { HighlightMaybeRowProps } from '@/types/highlight-component.types';
import { formatHighlightTime, highlightEnumKey } from '@/utilities/highlight-format.utility';

/** One moment below the quality bar, with the button that makes a clip of it. */
export function HighlightMaybeRow({
  item,
  canPick,
  isBusy,
  priceText,
  t,
  onPick,
}: HighlightMaybeRowProps): React.ReactElement {
  const range = {
    start: formatHighlightTime(item.startMs),
    end: formatHighlightTime(item.endMs),
  };
  return (
    <li
      className="border-border bg-card flex min-w-0 flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between"
      data-testid="highlight-maybe-row"
    >
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Badge variant="outline">
            {t(highlightEnumKey(HighlightEnumSection.CATEGORIES, item.category))}
          </Badge>
          <span>{t('highlights.maybe.score', { score: Math.round(item.score) })}</span>
          <span className="text-muted-foreground">{t('highlights.maybe.sourceRange', range)}</span>
          <span className="text-muted-foreground">{priceText}</span>
        </div>
        {item.reason === '' ? null : (
          <p className="text-muted-foreground text-sm [overflow-wrap:anywhere]">{item.reason}</p>
        )}
      </div>
      <Button
        variant="outline"
        size="sm"
        className="shrink-0 gap-1"
        disabled={!canPick || isBusy}
        aria-label={t('highlights.maybe.pickLabel', range)}
        onClick={() => onPick(item)}
      >
        <Plus className="h-4 w-4" aria-hidden="true" />
        {t('highlights.maybe.pick')}
      </Button>
    </li>
  );
}
