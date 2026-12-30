import { z } from 'zod';

import {
  CHART_LABEL_MAX_CHARS,
  CHART_MAX_POINTS,
  CHART_MAX_VALUE,
  CHART_TEXT_MAX_CHARS,
  CHART_UNIT_MAX_CHARS,
} from '@/constants/answer-chart.constants';
import { AnswerChartType } from '@/enums/answer-chart-type.enum';

const text = z.string().trim().max(CHART_TEXT_MAX_CHARS).optional();

export const answerChartSchema = z.object({
  chartType: z.nativeEnum(AnswerChartType),
  title: text,
  unit: z.string().trim().max(CHART_UNIT_MAX_CHARS).optional(),
  note: text,
  series: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(CHART_LABEL_MAX_CHARS),
        value: z.number().min(0).max(CHART_MAX_VALUE),
      }),
    )
    .min(1)
    .max(CHART_MAX_POINTS),
});
