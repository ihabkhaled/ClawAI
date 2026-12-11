import { KeyRound } from 'lucide-react';

import { Input } from '@/components/ui/input';
import { PLUGIN_CREDENTIAL_MAX_LENGTH } from '@/constants/plugin-installs.constants';
import { PLUGIN_SERVER_HEADER_NAME_MAX_LENGTH } from '@/constants/plugin-servers.constants';
import type { PluginServerAccessFieldsProps } from '@/types/plugin-servers.types';

/** An optional key sent as one header. Write-only: it is never shown again. */
export function PluginServerKeyFields({
  values,
  setValue,
  t,
}: PluginServerAccessFieldsProps): React.ReactElement {
  return (
    <div className="space-y-3 rounded-lg border p-3">
      <p className="flex items-center gap-2 text-sm font-medium">
        <KeyRound className="h-4 w-4" aria-hidden="true" />
        {t('pluginsServers.form.keyTitle')}
      </p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="plugin-server-header" className="text-xs font-medium">
            {t('pluginsServers.form.headerLabel')}
          </label>
          <Input
            id="plugin-server-header"
            dir="ltr"
            autoComplete="off"
            spellCheck={false}
            value={values.headerName}
            maxLength={PLUGIN_SERVER_HEADER_NAME_MAX_LENGTH}
            onChange={(event) => {
              setValue('headerName', event.target.value);
            }}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="plugin-server-key" className="text-xs font-medium">
            {t('pluginsServers.form.keyLabel')}
          </label>
          <Input
            id="plugin-server-key"
            type="password"
            dir="ltr"
            autoComplete="new-password"
            spellCheck={false}
            value={values.headerValue}
            maxLength={PLUGIN_CREDENTIAL_MAX_LENGTH}
            placeholder={t('pluginsServers.form.keyPlaceholder')}
            onChange={(event) => {
              setValue('headerValue', event.target.value);
            }}
          />
        </div>
      </div>
      <p className="text-muted-foreground text-xs">{t('pluginsServers.form.keyHelp')}</p>
    </div>
  );
}
