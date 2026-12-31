import { Clock, Coins, Gauge, Hash, Timer } from 'lucide-react';

import { useTranslation } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { StreamMetricsHudProps } from '@/types';
import {
  formatCostUsd,
  formatElapsed,
  formatStreamTokens,
  formatTokensPerSecond,
} from '@/utilities';

export function StreamMetricsHud({
  metrics,
  usage,
  className,
}: StreamMetricsHudProps): React.ReactElement | null {
  const { t, locale } = useTranslation();
  if (metrics === undefined && usage === undefined) {
    return null;
  }

  const tps = formatTokensPerSecond(metrics?.tokensPerSecond);
  // Before anything is written, "0 tokens" and "cost unavailable" are not facts yet.
  const tokens = formatStreamTokens(
    usage?.totalTokens ?? (metrics?.generatedTokens || undefined),
    locale,
  );
  const ttft =
    metrics?.timeToFirstTokenMs !== undefined
      ? formatElapsed(metrics.timeToFirstTokenMs, locale)
      : null;
  const elapsed =
    metrics?.elapsedMs !== undefined ? formatElapsed(metrics.elapsedMs, locale) : null;
  // A usage frame without a price must not hide the estimate; with neither there is no cost line.
  const cost =
    formatCostUsd(usage?.finalCostUsd, usage?.costAvailable === true) ??
    formatCostUsd(metrics?.estimatedCostUsd, true);

  return (
    <div
      className={cn(
        'touch:text-xs text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]',
        className,
      )}
    >
      {elapsed !== null ? (
        <span className="inline-flex items-center gap-1" title={t('chat.stream.elapsed')}>
          <Clock className="h-3 w-3" /> {elapsed}
        </span>
      ) : null}
      {ttft !== null ? (
        <span className="inline-flex items-center gap-1" title={t('chat.stream.timeToFirstToken')}>
          <Timer className="h-3 w-3" /> {t('chat.stream.ttft')} <bdi>{ttft}</bdi>
        </span>
      ) : null}
      {tps !== null ? (
        <span className="inline-flex items-center gap-1" title={t('chat.stream.throughput')}>
          <Gauge className="h-3 w-3" /> <bdi dir="ltr">{tps}</bdi>
        </span>
      ) : null}
      {tokens !== null ? (
        <span className="inline-flex items-center gap-1" title={t('chat.stream.tokens')}>
          <Hash className="h-3 w-3" /> {tokens} {t('chat.stream.tokens')}
        </span>
      ) : null}
      {cost !== null ? (
        <span className="inline-flex items-center gap-1" title={t('chat.stream.cost')}>
          <Coins className="h-3 w-3" /> {cost}
        </span>
      ) : null}
    </div>
  );
}
