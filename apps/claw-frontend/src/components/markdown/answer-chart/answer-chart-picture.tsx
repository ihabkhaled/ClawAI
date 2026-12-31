import type { ReactElement } from 'react';

import { AreaLineChart } from '@/components/charts/area-line-chart';
import { DonutChart } from '@/components/charts/donut-chart';
import { HorizontalBarChart } from '@/components/charts/horizontal-bar-chart';
import { StackedBarChart } from '@/components/charts/stacked-bar-chart';
import { AnswerChartType } from '@/enums/answer-chart-type.enum';
import { useTranslation } from '@/lib/i18n';
import type { AnswerChartPictureProps } from '@/types/answer-chart.types';
import { formatChartValue, shortAxisLabel, uniqueLabels } from '@/utilities/answer-chart.utility';

/** The drawing for one chart, made of the app's own chart components. */
export function AnswerChartPicture({ chart }: AnswerChartPictureProps): ReactElement {
  const { t } = useTranslation();
  const name = chart.title || t('answerChart.label');
  const format = (value: number): string => formatChartValue(value, chart.unit);
  const slices = chart.series.map((point, index) => ({
    key: String(index),
    label: point.label,
    value: point.value,
    hint: point.label,
  }));

  const axisLabels = uniqueLabels(chart.series.map((point) => shortAxisLabel(point.label)));

  if (chart.chartType === AnswerChartType.HorizontalBar) {
    return (
      <HorizontalBarChart data={slices} ariaLabel={name} emptyLabel={name} formatValue={format} />
    );
  }
  if (chart.chartType === AnswerChartType.Donut) {
    return <DonutChart slices={slices} ariaLabel={name} emptyLabel={name} formatValue={format} />;
  }
  if (chart.chartType === AnswerChartType.Line) {
    return (
      <AreaLineChart
        points={chart.series.map((point, index) => ({
          label: axisLabels[index] ?? '',
          value: point.value,
        }))}
        ariaLabel={name}
        emptyLabel={name}
        formatValue={format}
      />
    );
  }
  return (
    <StackedBarChart
      labels={axisLabels}
      series={[
        {
          key: 'value',
          label: chart.unit || t('answerChart.value'),
          values: chart.series.map((point) => point.value),
          colorIndex: 0,
        },
      ]}
      ariaLabel={name}
      emptyLabel={name}
      formatValue={format}
    />
  );
}
