import { Permission } from '@/enums/permission.enum';
import { PlanFeature } from '@/enums/plan-feature.enum';
import { usePermissions } from '@/hooks/auth/use-permissions';
import { usePlanFeatures } from '@/hooks/auth/use-plan-features';

/** True for a user whose role and plan allow plugins, so a link to the connections page is worth showing. */
export function usePlatformConnectionsAvailable(): boolean {
  const { can } = usePermissions();
  const features = usePlanFeatures();
  return can(Permission.PLUGINS_USE) && features.has(PlanFeature.ALLOW_PLUGINS);
}
