'use client';

import type { ReactElement, ReactNode } from 'react';

import { WatchdogNavTabs } from '@/components/admin/watchdog/watchdog-nav-tabs';
import { PageHeader } from '@/components/common/page-header';
import { useWatchdogNav } from '@/hooks/admin/use-watchdog-nav';

/** Header and tabs shared by every `/admin/security/watchdog` route (apps/claw-security-watchdog). */
export default function AdminSecurityWatchdogLayout({
  children,
}: {
  children: ReactNode;
}): ReactElement {
  const { t, tabs } = useWatchdogNav();
  return (
    <div className="flex flex-col gap-4 p-4 sm:p-6">
      <PageHeader title={t('adminWatchdog.title')} description={t('adminWatchdog.description')} />
      <WatchdogNavTabs tabs={tabs} label={t('adminWatchdog.pages.nav.label')} />
      {children}
    </div>
  );
}
