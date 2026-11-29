import { LiveCardEnhance } from '@/components/live/live-card-enhance';
import { LiveCardVersionsPopover } from '@/components/live/live-card-versions-popover';
import { LiveReportBody } from '@/components/live/live-report-body';
import { Badge } from '@/components/ui/badge';
import {
  LIVE_CARD_ACCENT_CLASSES,
  LIVE_FEED_KIND_KEYS,
  LIVE_HIGHLIGHT_TYPE_KEYS,
  LIVE_IMPORTANCE_DOTS,
  LIVE_SECTIONED_CARD_KINDS,
} from '@/constants/live.constants';
import { LiveCardLanguageState } from '@/enums/live.enum';
import type { LiveFeedCardProps } from '@/types/live.types';
import { cn } from '@/utilities';
import { formatLiveClock } from '@/utilities/live-request.utility';

/**
 * One summary, highlight or visual card; translated text when the session language has it. A coloured
 * start-edge stripe tells the kind apart at a glance, importance is three dots (the number stays in
 * the accessible name), and the actions sit quietly at the end of the card.
 */
export function LiveFeedCardItem({
  card,
  t,
  locale,
  allowEnhance,
  clockOrigin = null,
}: LiveFeedCardProps): React.ReactElement {
  const label =
    card.highlightType === null
      ? t(LIVE_FEED_KIND_KEYS[card.kind])
      : t(LIVE_HIGHLIGHT_TYPE_KEYS[card.highlightType]);
  const importanceLabel = t('live.card.importance', { value: card.importance });
  return (
    <article
      className={cn(
        'border-border bg-card/70 hover:bg-card flex flex-col gap-2 rounded-xl border border-s-4 p-3 shadow-sm transition-colors',
        LIVE_CARD_ACCENT_CLASSES[card.kind],
      )}
      data-testid={`live-card-${card.eventId}`}
    >
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Badge variant={card.highlightType === null ? 'secondary' : 'info'}>{label}</Badge>
        <time className="text-muted-foreground tabular-nums">
          {formatLiveClock(card.startAt, locale, clockOrigin)}
        </time>
        {card.importance > 0 ? (
          <span
            className="ms-auto flex items-center gap-1"
            role="img"
            aria-label={importanceLabel}
            title={importanceLabel}
          >
            {LIVE_IMPORTANCE_DOTS.map((dot) => (
              <span
                key={dot}
                className={cn(
                  'h-1.5 w-1.5 rounded-full',
                  dot <= card.importance ? 'bg-primary' : 'bg-muted',
                )}
              />
            ))}
          </span>
        ) : null}
      </div>
      {card.languageState === LiveCardLanguageState.PENDING ? (
        <p
          className="text-muted-foreground flex items-center gap-2 text-sm"
          data-testid="live-card-translating"
        >
          <span className="bg-primary h-1.5 w-1.5 animate-pulse rounded-full" aria-hidden="true" />
          {t('live.card.translating')}
        </p>
      ) : (
        <>
          {card.title ? (
            <h3 className="text-foreground text-sm leading-snug font-semibold" dir="auto">
              {card.translatedTitle ?? card.title}
            </h3>
          ) : null}
          {LIVE_SECTIONED_CARD_KINDS.has(card.kind) ? (
            <LiveReportBody body={card.translatedBody ?? card.body} />
          ) : (
            <p
              className="text-foreground/90 text-sm leading-relaxed whitespace-pre-line"
              dir="auto"
            >
              {card.translatedBody ?? card.body}
            </p>
          )}
          {card.languageState === LiveCardLanguageState.ORIGINAL ? (
            <p className="text-muted-foreground text-xs" data-testid="live-card-original">
              {t('live.card.originalLanguage')}
            </p>
          ) : null}
        </>
      )}
      {card.version > 1 || allowEnhance ? (
        <div className="-mb-1 flex flex-wrap items-center justify-end gap-1">
          {card.version > 1 ? (
            <LiveCardVersionsPopover eventId={card.eventId} t={t} locale={locale} />
          ) : null}
          {allowEnhance ? <LiveCardEnhance eventId={card.eventId} t={t} locale={locale} /> : null}
        </div>
      ) : null}
    </article>
  );
}
