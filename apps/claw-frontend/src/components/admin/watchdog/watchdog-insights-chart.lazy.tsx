'use client';

import dynamic from 'next/dynamic';

import { Skeleton } from '@/components/ui/skeleton';

/** The chart arrives in its own chunk, after the numbers around it are on screen. */
export const WatchdogInsightsChartLazy = dynamic(
  async () => (await import('./watchdog-insights-chart')).WatchdogInsightsChart,
  { ssr: false, loading: () => <Skeleton className="h-32 w-full" /> },
);
