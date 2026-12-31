'use client';

import { BarChart3, CheckCircle, Clock, Trophy, XCircle, Zap } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { useParallelSummaryBar } from '@/hooks/chat/use-parallel-summary-bar';
import { useDisplayLocale } from '@/hooks/use-display-locale';
import type { ParallelSummaryBarProps } from '@/types';
import { formatCount, formatLatency } from '@/utilities';

export function ParallelSummaryBar({ messages, t }: ParallelSummaryBarProps): React.ReactElement {
  const locale = useDisplayLocale();
  const {
    completedCount,
    failedCount,
    timeoutCount,
    fastestModel,
    bestModel,
    bestIsJudged,
    avgLatencyMs,
    totalTokens,
  } = useParallelSummaryBar(messages);

  return (
    <Card>
      <CardContent className="flex flex-wrap items-center gap-4 py-3">
        <div className="flex items-center gap-1.5">
          <BarChart3 className="text-muted-foreground h-4 w-4" />
          <span className="text-sm font-medium">{t('compare.summaryTitle')}</span>
        </div>

        <Badge variant="secondary" className="gap-1">
          {t('compare.modelsCompared')}: {messages.length}
        </Badge>

        {completedCount > 0 ? (
          <Badge variant="outline" className="text-success gap-1">
            <CheckCircle className="h-3 w-3" />
            {t('compare.completedCount', { count: completedCount })}
          </Badge>
        ) : null}

        {failedCount > 0 ? (
          <Badge variant="outline" className="text-destructive gap-1">
            <XCircle className="h-3 w-3" />
            {t('compare.failedCount', { count: failedCount })}
          </Badge>
        ) : null}

        {timeoutCount > 0 ? (
          <Badge variant="outline" className="text-warning gap-1">
            <Clock className="h-3 w-3" />
            {t('compare.timeoutCount', { count: timeoutCount })}
          </Badge>
        ) : null}

        {fastestModel ? (
          <div className="flex items-center gap-1 text-sm">
            <Zap className="text-success h-3.5 w-3.5" />
            <span className="text-muted-foreground">{t('compare.fastest')}:</span>
            <span className="font-medium">{fastestModel}</span>
          </div>
        ) : null}

        {bestModel && (bestIsJudged || bestModel !== fastestModel) ? (
          <div className="flex items-center gap-1 text-sm">
            <Trophy className="text-warning h-3.5 w-3.5" />
            <span className="text-muted-foreground">
              {t(bestIsJudged ? 'compare.ranking.winner' : 'compare.bestResponse')}:
            </span>
            <span className="font-medium">{bestModel}</span>
          </div>
        ) : null}

        {avgLatencyMs > 0 ? (
          <div className="text-muted-foreground flex items-center gap-1 text-sm">
            <Clock className="h-3.5 w-3.5" />
            {t('compare.avgLatencyLabel')}: {formatLatency(avgLatencyMs, locale)}
          </div>
        ) : null}

        {totalTokens > 0 ? (
          <div className="text-muted-foreground text-sm">
            {t('compare.totalTokens')}: {formatCount(totalTokens, locale)}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
