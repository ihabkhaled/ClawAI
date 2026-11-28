'use client';

import { AlertTriangle, ShieldCheck } from 'lucide-react';

import { AbuseSignalRow } from '@/components/admin/abuse/abuse-signal-row';
import { AbuseSuspensionRow } from '@/components/admin/abuse/abuse-suspension-row';
import { AbuseSwitchedOffNote } from '@/components/admin/abuse/abuse-switched-off-note';
import { EmptyState } from '@/components/common/empty-state';
import { LoadingSpinner } from '@/components/common/loading-spinner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyStateVariant } from '@/enums/empty-state-variant.enum';
import { useAdminUserAbuse } from '@/hooks/admin/use-admin-user-abuse';
import type { UserAbusePanelProps } from '@/types/admin-abuse.types';
import { isAbuseHistoryEmpty } from '@/utilities/admin-user-abuse.utility';

/**
 * The abuse history of one account, inside the user detail dialog: automatic suspensions (step,
 * reason, dates, who lifted it, the counts it was decided on), recent stored signals and the two
 * flags that never suspend. Admin only (the endpoint needs ADMIN_USERS_MANAGE, like the page).
 * Mounted with `key={userId}` so another row never shows the previous account's history while the
 * new one loads. Lifting a suspension is the existing Unban button, not a control here.
 */
export function UserAbusePanel({ userId, locale, t }: UserAbusePanelProps): React.ReactElement {
  const { view, isLoading, isError, refetch } = useAdminUserAbuse(userId);
  let body: React.ReactElement;
  if (isLoading) {
    body = <LoadingSpinner className="min-h-24" label={t('adminAbuse.history.loading')} />;
  } else if (isError || view === undefined) {
    body = (
      <EmptyState
        icon={AlertTriangle}
        title={t('adminAbuse.history.loadFailed')}
        variant={EmptyStateVariant.Compact}
        action={
          <Button variant="outline" size="sm" onClick={refetch}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  } else if (isAbuseHistoryEmpty(view)) {
    body = (
      <div data-testid="user-abuse-empty">
        <EmptyState
          icon={ShieldCheck}
          title={t('adminAbuse.history.empty')}
          variant={EmptyStateVariant.Compact}
        />
        <AbuseSwitchedOffNote autoSuspendEnabled={view.autoSuspendEnabled} t={t} />
      </div>
    );
  } else {
    body = (
      <div className="space-y-4" data-testid="user-abuse-history">
        <AbuseSwitchedOffNote autoSuspendEnabled={view.autoSuspendEnabled} t={t} />
        <div className="flex flex-wrap gap-2">
          {view.bannedDeviceSignins > 0 ? (
            <Badge variant="warning" data-testid="user-abuse-banned-device">
              {t('adminAbuse.history.bannedDeviceSignins', { count: view.bannedDeviceSignins })}
            </Badge>
          ) : null}
          {view.tokenReuseEvents > 0 ? (
            <Badge variant="warning" data-testid="user-abuse-token-reuse">
              {t('adminAbuse.history.tokenReuseEvents', { count: view.tokenReuseEvents })}
            </Badge>
          ) : null}
        </div>
        <div className="space-y-1">
          <h4 className="text-sm font-medium">{t('adminAbuse.history.suspensionsTitle')}</h4>
          {view.suspensions.length === 0 ? (
            <p className="text-muted-foreground text-xs" data-testid="user-abuse-no-suspensions">
              {t('adminAbuse.history.noSuspensions')}
            </p>
          ) : (
            <ul
              className="divide-border max-h-56 divide-y overflow-y-auto"
              data-testid="user-abuse-suspensions"
            >
              {view.suspensions.map((suspension) => (
                <AbuseSuspensionRow
                  key={suspension.id}
                  suspension={suspension}
                  locale={locale}
                  t={t}
                />
              ))}
            </ul>
          )}
        </div>
        <div className="space-y-1">
          <h4 className="text-sm font-medium">{t('adminAbuse.history.signalsTitle')}</h4>
          {view.signals.length === 0 ? (
            <p className="text-muted-foreground text-xs" data-testid="user-abuse-no-signals">
              {t('adminAbuse.history.noSignals')}
            </p>
          ) : (
            <ul
              className="divide-border max-h-56 divide-y overflow-y-auto"
              data-testid="user-abuse-signals"
            >
              {view.signals.map((signal) => (
                <AbuseSignalRow
                  key={`${signal.code}-${signal.bucketStart}`}
                  signal={signal}
                  locale={locale}
                  t={t}
                />
              ))}
            </ul>
          )}
        </div>
      </div>
    );
  }

  return (
    <section className="border-border space-y-3 border-t pt-4" data-testid="user-abuse-panel">
      <h3 className="text-sm font-semibold">{t('adminAbuse.history.title')}</h3>
      {body}
    </section>
  );
}
