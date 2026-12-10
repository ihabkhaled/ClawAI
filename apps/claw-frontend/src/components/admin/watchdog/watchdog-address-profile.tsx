import type { ReactElement } from 'react';

import { WatchdogAddressCounts } from '@/components/admin/watchdog/watchdog-address-counts';
import { WatchdogAddressHistory } from '@/components/admin/watchdog/watchdog-address-history';
import { WatchdogDetailSection } from '@/components/admin/watchdog/watchdog-detail-section';
import { Badge } from '@/components/ui/badge';
import type { WatchdogAddressProfileProps } from '@/types/watchdog-address.types';
import {
  getWatchdogAddressLocationFields,
  getWatchdogAddressSeenFields,
  getWatchdogAddressTagLabel,
} from '@/utilities/watchdog-address.utility';

/** Everything known about one address. */
export function WatchdogAddressProfile({ data, t }: WatchdogAddressProfileProps): ReactElement {
  return (
    <div className="bg-card border-border flex min-w-0 flex-col gap-4 rounded-lg border p-3 text-sm">
      {data.tags.length === 0 ? null : (
        <ul
          aria-label={t('adminWatchdog.address.profile.tags')}
          className="flex flex-wrap gap-2"
          data-testid="watchdog-address-tags"
        >
          {data.tags.map((tag) => (
            <li key={tag}>
              <Badge variant="outline">{getWatchdogAddressTagLabel(t, tag)}</Badge>
            </li>
          ))}
        </ul>
      )}
      {data.databaseAvailable ? (
        <WatchdogDetailSection
          title={t('adminWatchdog.address.profile.location')}
          fields={getWatchdogAddressLocationFields(t, data)}
        />
      ) : (
        <p role="note" className="bg-muted rounded-md p-2">
          {t('adminWatchdog.address.profile.databaseMissing')}
        </p>
      )}
      <WatchdogDetailSection
        title={t('adminWatchdog.address.profile.activity')}
        fields={getWatchdogAddressSeenFields(t, data)}
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <WatchdogAddressCounts
          title={t('adminWatchdog.address.profile.byKind')}
          items={data.alertsByKind}
          asKinds
          t={t}
        />
        <WatchdogAddressCounts
          title={t('adminWatchdog.address.profile.outcomes')}
          items={data.outcomes}
          asOutcomes
          t={t}
        />
      </div>
      <WatchdogAddressHistory data={data} t={t} />
    </div>
  );
}
