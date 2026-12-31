'use client';

import { lazy, Suspense } from 'react';

import { ErrorBoundary } from '@/components/common/error-boundary';
import type { AnswerChartBlockProps } from '@/types/answer-chart.types';

const AnswerChartBlock = lazy(async () => ({
  default: (await import('./answer-chart-block')).AnswerChartBlock,
}));

/**
 * Fetched only when an answer holds a chart block (rules/47). The written code shows while the chunk
 * loads, and stays if it cannot be loaded.
 */
export function AnswerChartBlockLazy({
  source,
  fallback,
}: AnswerChartBlockProps): React.ReactElement {
  return (
    <ErrorBoundary fallback={fallback}>
      <Suspense fallback={fallback}>
        <AnswerChartBlock source={source} fallback={fallback} />
      </Suspense>
    </ErrorBoundary>
  );
}
