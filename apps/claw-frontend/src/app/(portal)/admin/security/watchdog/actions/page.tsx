'use client';

import type { ReactElement } from 'react';

import { WatchdogActionsList } from '@/components/admin/watchdog/watchdog-actions-list';
import { useWatchdogActionsPage } from '@/hooks/admin/use-watchdog-actions-page';

/** `/admin/security/watchdog/actions` */
export default function AdminSecurityWatchdogActionsPage(): ReactElement {
  const { t, actions } = useWatchdogActionsPage();
  return <WatchdogActionsList view={actions} t={t} />;
}
