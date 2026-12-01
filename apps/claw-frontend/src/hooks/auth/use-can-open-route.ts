import { useCallback } from 'react';

import { usePermissions } from '@/hooks/auth/use-permissions';
import { usePlanFeatures } from '@/hooks/auth/use-plan-features';
import { isRouteOpenTo } from '@/utilities/route-permission.utility';

/**
 * Whether the route gate would let the signed-in account open an address. A link drawn outside the
 * sidebar asks this first, so it never offers a page that answers "Access denied".
 */
export function useCanOpenRoute(): (route: string) => boolean {
  const { can } = usePermissions();
  const { has } = usePlanFeatures();
  return useCallback((route: string) => isRouteOpenTo(route, can, has), [can, has]);
}
