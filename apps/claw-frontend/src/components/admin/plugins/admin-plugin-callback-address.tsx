'use client';

import { Input } from '@/components/ui/input';
import { usePluginCallbackAddress } from '@/hooks/plugins/use-plugin-callback-address';
import type { PluginOAuthAppsTabProps } from '@/types/plugin-oauth-apps.types';

/** The one address to give every provider as the app's redirect address. Read-only, selects on focus. */
export function AdminPluginCallbackAddress({ t }: PluginOAuthAppsTabProps): React.ReactElement {
  const address = usePluginCallbackAddress();
  return (
    <div className="space-y-1.5">
      <label htmlFor="admin-plugin-callback-address" className="text-sm font-medium">
        {t('pluginConnect.admin.callbackLabel')}
      </label>
      <Input
        id="admin-plugin-callback-address"
        readOnly
        dir="ltr"
        value={address}
        aria-describedby="admin-plugin-callback-help"
        onFocus={(event) => {
          event.target.select();
        }}
      />
      <p id="admin-plugin-callback-help" className="text-muted-foreground text-xs">
        {t('pluginConnect.admin.callbackHelp')}
      </p>
    </div>
  );
}
