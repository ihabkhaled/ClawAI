'use client';

import { AlertTriangle, SearchX } from 'lucide-react';
import Link from 'next/link';
import type { ReactElement } from 'react';

import { WatchdogAddressProfile } from '@/components/admin/watchdog/watchdog-address-profile';
import { WatchdogAddressTimeline } from '@/components/admin/watchdog/watchdog-address-timeline';
import { EmptyState } from '@/components/common/empty-state';
import { LoadingSpinner } from '@/components/common/loading-spinner';
import { Button } from '@/components/ui/button';
import { ROUTES } from '@/constants/routes.constants';
import { useWatchdogAddressPage } from '@/hooks/admin/use-watchdog-address-page';

/** `/admin/security/watchdog/addresses/[ip]` */
export default function AdminSecurityWatchdogAddressPage(): ReactElement {
  const { t, address, isValidAddress, data, isLoading, isError, error, retry, timeline } =
    useWatchdogAddressPage();
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <Link
        href={ROUTES.ADMIN_SECURITY_WATCHDOG_ALERTS}
        className="text-primary touch:min-h-11 inline-flex items-center self-start text-sm underline underline-offset-2"
      >
        {t('adminWatchdog.address.profile.back')}
      </Link>
      <h2 className="min-w-0 text-lg font-semibold break-all">
        {t('adminWatchdog.address.profile.title', { address })}
      </h2>
      {isValidAddress ? null : (
        <EmptyState icon={SearchX} title={t('adminWatchdog.address.profile.invalid')} />
      )}
      {isLoading ? <LoadingSpinner label={t('adminWatchdog.address.profile.loading')} /> : null}
      {isError && data === null ? (
        <EmptyState
          icon={AlertTriangle}
          title={error === null ? t('adminWatchdog.address.profile.failed') : t(error.messageKey)}
          action={
            <Button type="button" variant="outline" onClick={retry}>
              {t('common.retry')}
            </Button>
          }
        />
      ) : null}
      {data === null ? null : <WatchdogAddressProfile data={data} t={t} />}
      {isValidAddress ? <WatchdogAddressTimeline timeline={timeline} t={t} /> : null}
    </div>
  );
}
