import type { ReactElement } from 'react';

import { RegistrySettingRow } from '@/components/admin/registry-settings/registry-setting-row';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useRegistryGroupLabel } from '@/hooks/admin/use-registry-setting-text';
import type { RegistrySettingGroupCardProps } from '@/types/registry-settings-ui.types';

/** One category of settings. */
export function RegistrySettingsGroupCard({
  group,
  t,
  ...row
}: RegistrySettingGroupCardProps): ReactElement {
  const groupLabel = useRegistryGroupLabel(group.name);
  return (
    <Card data-testid={`registry-group-${group.name}`}>
      <CardHeader>
        <CardTitle className="text-base">
          {group.name === '' ? t('registrySettings.ungrouped') : groupLabel}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="divide-border divide-y">
          {group.items.map((setting) => (
            <RegistrySettingRow key={setting.key} setting={setting} t={t} {...row} />
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
