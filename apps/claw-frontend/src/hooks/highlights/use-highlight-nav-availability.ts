import { Permission } from '@/enums/permission.enum';
import { usePermissions } from '@/hooks/auth/use-permissions';
import { useHighlightConfig } from '@/hooks/highlights/use-highlight-config';

/** True when the navigation may show Highlight Studio: HIGHLIGHTS_USE and `featureAvailable`. */
export function useHighlightNavAvailability(): boolean {
  const { can } = usePermissions();
  const { config } = useHighlightConfig(can(Permission.HIGHLIGHTS_USE));
  return config?.featureAvailable === true;
}
