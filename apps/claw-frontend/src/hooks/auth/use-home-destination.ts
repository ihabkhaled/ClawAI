import { Permission } from '@/enums';
import { usePermissions } from '@/hooks/auth/use-permissions';
import type { HomeDestination } from '@/types/home-route.types';
import { resolveHomeDestination } from '@/utilities/home-route.utility';

/** Where a "back home" button goes for the signed-in account, with its matching label. */
export function useHomeDestination(): HomeDestination {
  const { can } = usePermissions();
  return resolveHomeDestination(can(Permission.VIEW_DASHBOARD));
}
