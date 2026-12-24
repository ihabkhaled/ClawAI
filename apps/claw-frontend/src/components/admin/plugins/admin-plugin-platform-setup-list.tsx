import { Badge } from '@/components/ui/badge';
import type { PluginPlatformSetupListProps } from '@/types/plugin-oauth-apps.types';

/** Every platform and whether its app is set up, so an admin sees what is still missing. */
export function AdminPluginPlatformSetupList({
  platforms,
  t,
}: PluginPlatformSetupListProps): React.ReactElement {
  return (
    <ul
      aria-label={t('pluginConnect.admin.platformsLabel')}
      className="divide-border border-border grid grid-cols-1 divide-y rounded-lg border sm:grid-cols-2 sm:divide-y-0"
    >
      {platforms.map((platform) => (
        <li key={platform.slug} className="flex items-center justify-between gap-3 p-3 text-sm">
          <span className="min-w-0 truncate">{platform.name}</span>
          <Badge variant={platform.needsAdminSetup ? 'warning' : 'success'}>
            {platform.needsAdminSetup
              ? t('pluginConnect.admin.needsApp')
              : t('pluginConnect.admin.ready')}
          </Badge>
        </li>
      ))}
    </ul>
  );
}
