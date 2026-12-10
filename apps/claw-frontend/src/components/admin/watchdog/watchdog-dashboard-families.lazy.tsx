'use client';

import dynamic from 'next/dynamic';

import { Skeleton } from '@/components/ui/skeleton';

/** The charts arrive in their own chunk, after the numbers above them are on screen. */
export const WatchdogDashboardFamiliesLazy = dynamic(
  async () => (await import('./watchdog-dashboard-families')).WatchdogDashboardFamilies,
  { ssr: false, loading: () => <Skeleton className="h-32 w-full" /> },
);
