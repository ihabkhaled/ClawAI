import type { ReactElement } from 'react';

import { CopyButton } from '@/components/common/copy-button';
import { AnswerChartPicture } from '@/components/markdown/answer-chart/answer-chart-picture';
import { ComponentSize } from '@/enums';
import { AnswerChartType } from '@/enums/answer-chart-type.enum';
import { useTranslation } from '@/lib/i18n';
import type { AnswerChartBlockProps } from '@/types/answer-chart.types';
import { formatChartValue, readAnswerChart, uniqueLabels } from '@/utilities/answer-chart.utility';
import { resolveTextDirection } from '@/utilities/text-direction.utility';

/**
 * A ```chart block of an answer, drawn. Anything that is not a valid chart is returned as the code
 * block that was written. Every value is real text: in the drawing itself for horizontal bars, and
 * in the values list for the others.
 */
export function AnswerChartBlock({ source, fallback }: AnswerChartBlockProps): ReactElement {
  const { t } = useTranslation();
  const chart = readAnswerChart(source);
  if (chart === null) {
    return <>{fallback}</>;
  }
  const direction = resolveTextDirection(
    [chart.title ?? '', ...chart.series.map((point) => point.label)].join(' '),
  );
  return (
    <figure
      dir={direction}
      className="border-border my-2 max-w-full min-w-0 space-y-2 rounded-lg border p-3"
      data-testid="answer-chart"
    >
      <div className="flex items-start justify-between gap-2">
        <figcaption className="min-w-0 text-sm font-medium break-words">
          <bdi>{chart.title || t('answerChart.label')}</bdi>
        </figcaption>
        <CopyButton
          text={source}
          label={t('answerChart.copySource')}
          size={ComponentSize.SM}
          className="h-7 w-7 shrink-0"
        />
      </div>
      <AnswerChartPicture chart={chart} />
      {chart.chartType === AnswerChartType.HorizontalBar ? null : (
        <details className="text-sm">
          <summary className="focus-visible:ring-ring cursor-pointer rounded focus-visible:ring-2 focus-visible:outline-none">
            {t('answerChart.showValues')}
          </summary>
          <ul className="mt-1 space-y-0.5">
            {uniqueLabels(chart.series.map((point) => point.label)).map((key, index) => (
              <li key={key} className="flex justify-between gap-3">
                <bdi
                  dir={resolveTextDirection(chart.series[index]?.label ?? '')}
                  className="min-w-0 break-words"
                >
                  {chart.series[index]?.label}
                </bdi>
                <bdi className="shrink-0 tabular-nums">
                  {formatChartValue(chart.series[index]?.value ?? 0, chart.unit)}
                </bdi>
              </li>
            ))}
          </ul>
        </details>
      )}
      {chart.note ? (
        <p
          dir={resolveTextDirection(chart.note)}
          className="text-muted-foreground text-xs break-words"
        >
          {chart.note}
        </p>
      ) : null}
    </figure>
  );
}
