import type { ReactNode } from 'react';
import type { z } from 'zod';

import type { answerChartSchema } from '@/lib/validation/answer-chart.schema';

export type AnswerChart = z.infer<typeof answerChartSchema>;

/** The written block, and what to show instead when it is not a valid chart. */
export type AnswerChartBlockProps = {
  source: string;
  fallback: ReactNode;
};

export type AnswerChartPictureProps = {
  chart: AnswerChart;
};

export type AnswerChartLocaleTranslation = {
  label: string;
  value: string;
  showValues: string;
  copySource: string;
};
