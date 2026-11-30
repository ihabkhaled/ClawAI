import type { ReactElement } from 'react';

import { AdminUsageLookupView } from '@/components/admin/feature-access/admin-usage-lookup-view';
import { useAdminHighlightUsageLookup } from '@/hooks/admin/highlights/use-admin-highlight-usage-lookup';

/** One user's Highlight use and cost (`GET /highlights/admin/users/:userId/usage`). */
export function AdminHighlightUsageLookup(): ReactElement {
  const lookup = useAdminHighlightUsageLookup();
  return <AdminUsageLookupView idPrefix="admin-highlight-usage" lookup={lookup} />;
}
