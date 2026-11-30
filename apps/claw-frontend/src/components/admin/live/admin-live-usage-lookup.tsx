import type { ReactElement } from 'react';

import { AdminUsageLookupView } from '@/components/admin/feature-access/admin-usage-lookup-view';
import { useAdminLiveUsageLookup } from '@/hooks/admin/live/use-admin-live-usage-lookup';

/** One user's Live minutes, limits and charges (`GET /live/admin/users/:userId/usage`). */
export function AdminLiveUsageLookup(): ReactElement {
  const lookup = useAdminLiveUsageLookup();
  return <AdminUsageLookupView idPrefix="admin-live-usage" lookup={lookup} />;
}
