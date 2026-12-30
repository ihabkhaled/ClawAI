import { CHART_AXIS_LABEL_MAX_CHARS } from '@/constants/answer-chart.constants';
import { AnswerChartType } from '@/enums/answer-chart-type.enum';
import { answerChartSchema } from '@/lib/validation/answer-chart.schema';
import type { AnswerChart } from '@/types/answer-chart.types';

/** The chart a block describes, or null when it is not one (including one still being written). */
export function readAnswerChart(source: string): AnswerChart | null {
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    return null;
  }
  const parsed = answerChartSchema.safeParse(value);
  if (!parsed.success) {
    return null;
  }
  // A ring with nothing in it has no slices to draw.
  const isEmptyRing =
    parsed.data.chartType === AnswerChartType.Donut &&
    parsed.data.series.every((point) => point.value === 0);
  return isEmptyRing ? null : parsed.data;
}

/** A value with its unit, in Latin digits; a percent sign sits against its number. */
export function formatChartValue(value: number, unit = ''): string {
  const written = String(Number.isInteger(value) ? value : Number(value.toFixed(2)));
  if (unit === '') {
    return written;
  }
  return unit === '%' ? `${written}%` : `${written} ${unit}`;
}

/** A label short enough to sit under an SVG picture, cut by code point. */
export function shortAxisLabel(label: string): string {
  const characters = [...label];
  return characters.length <= CHART_AXIS_LABEL_MAX_CHARS
    ? label
    : `${characters.slice(0, CHART_AXIS_LABEL_MAX_CHARS - 1).join('')}…`;
}

/** The same labels with repeats numbered, so each one can tell its mark apart. */
export function uniqueLabels(labels: readonly string[]): string[] {
  const seen = new Map<string, number>();
  return labels.map((label) => {
    const count = (seen.get(label) ?? 0) + 1;
    seen.set(label, count);
    return count === 1 ? label : `${label} (${String(count)})`;
  });
}
